// Live tickets for the online site, behind the Vercel function api/tickets.js (repo root).
// Tenants: open form, rate-limited. Manager: needs MANAGER_PASSCODE. Tickets are GitHub issues
// (src/tickets.js). Code triages each ticket the moment it arrives (safety net, technician, draft work
// order), so the tenant gets safety steps at once; then the GitHub Action re-triages it with Claude.
// Nothing is dispatched: work orders stay drafts until the manager approves them.
import { triageRequest } from './triage.js';
import { handleTenantMessage, completeRequest, markRead, applyDecision, reopenRequest } from './followup.js';
import { unitInfo, toLocalIso } from './data.js';
import {
  githubClient, issueFields, requestFromIssue, issueNumber, ticketId, visitorKey, rateLimitReason, passcodeOk, LABELS,
} from './tickets.js';

const RULES = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const MAX_TENANT_MESSAGES = 12; // per ticket: every reply can start a Claude run

export function liveConfig(env = process.env) {
  const repo = env.FIXFLOW_REPO || (env.VERCEL_GIT_REPO_OWNER && env.VERCEL_GIT_REPO_SLUG ? `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}` : '');
  return {
    token: env.FIXFLOW_GITHUB_TOKEN || '',
    repo,
    passcode: env.MANAGER_PASSCODE || '',
    perHour: Number(env.TICKETS_PER_HOUR) || 30,
    perVisitorPerHour: Number(env.TICKETS_PER_VISITOR_PER_HOUR) || 5,
    apiUrl: env.FIXFLOW_GITHUB_API_URL || 'https://api.github.com',
  };
}

const OPS = {
  status: 'GET', login: 'POST', create: 'POST', unit: 'GET', get: 'GET', reply: 'POST',
  list: 'GET', decision: 'POST', complete: 'POST', read: 'POST', reopen: 'POST',
};
const MANAGER_OPS = new Set(['list', 'decision', 'complete', 'read', 'reopen']);

// What leaves the server: everything but the keyed visitor hash used for rate limits.
const shown = (r) => { if (!r) return r; const { visitor, ...rest } = r; return rest; }; // eslint-disable-line no-unused-vars

/**
 * One API call. `req` = { method, query, body, headers, ip }. Returns { status, body }.
 * `fetchImpl` and `now` are swappable for tests.
 */
export async function handleTickets(req, { env = process.env, fetchImpl, now = () => toLocalIso(Date.now()) } = {}) {
  const cfg = liveConfig(env);
  const op = String(req.query?.op || '');
  const ok = (body) => ({ status: 200, body });
  const fail = (status, error) => ({ status, body: { error } });
  if (!OPS[op]) return fail(404, 'Unknown operation');
  if (req.method !== OPS[op]) return fail(405, `Use ${OPS[op]} for ${op}`);

  const live = Boolean(cfg.token && cfg.repo);
  if (op === 'status') return ok({ live, manager_login: live && Boolean(cfg.passcode), ai: live ? 'Claude, run by GitHub Actions' : null });
  if (!live) return fail(503, 'Live tickets are not set up on this site.');

  const manager = passcodeOk(req.headers?.['x-fixflow-manager'], cfg.passcode);
  if (op === 'login' || MANAGER_OPS.has(op)) {
    if (!cfg.passcode) return fail(403, 'The manager passcode is not set up on this site.');
    if (!manager) return fail(401, 'Wrong or missing manager passcode.');
    if (op === 'login') return ok({ ok: true });
  }

  const gh = githubClient({ token: cfg.token, repo: cfg.repo, baseUrl: cfg.apiUrl, fetchImpl });
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const at = now();

  async function load(id) {
    const n = issueNumber(id);
    if (!n) return null;
    try { return requestFromIssue(await gh.getIssue(n)); } catch (e) { if (e.status === 404) return null; throw e; }
  }
  // Save a request back to its issue. `runAi` starts a new Claude run (adds the needs-ai label afresh).
  async function save(r, { runAi = false } = {}) {
    r.rev = (r.rev || 0) + 1;
    const keepPending = r.ai_pending && !runAi;
    await gh.updateIssue(r.issue_number, issueFields(r, { needsAi: keepPending, aiFailed: r.ai_failed && !runAi, aiBudget: r.ai_budget && !runAi, pending: keepPending || runAi }));
    if (runAi) await gh.addLabels(r.issue_number, [LABELS.needsAi]);
    return { ...r, ai_pending: keepPending || runAi, ai_failed: r.ai_failed && !runAi, ai_budget: r.ai_budget && !runAi };
  }
  const tenantOwns = (r) => r && (manager || String(r.unit) === String(req.query?.unit ?? b.unit ?? '').trim());

  try {
    if (op === 'create') {
      const text = String(b.text || '').trim().slice(0, 5000);
      if (!text) return fail(400, 'Please describe the problem.');
      const u = unitInfo(b.unit);
      if (!u) return fail(400, 'Unknown unit number. Units are 101–125 through 601–625.');
      const visitor = visitorKey(req.ip, cfg.token);
      // "The last hour" is measured on the same clock as everything else here (`now`), not the machine clock,
      // so tests with a simulated time check the limit on any date (issue #25). In production they are the same.
      const nowMs = Date.parse(at);
      const recent = await gh.listTickets({ since: new Date(nowMs - 3600e3).toISOString(), max: 200 });
      const limited = rateLimitReason(recent, { visitor, now: nowMs, perHour: cfg.perHour, perVisitorPerHour: cfg.perVisitorPerHour });
      if (limited) return fail(429, limited);

      const r = {
        id: 'GH-new', source_case_id: null, unit: u.unit, tenant_name: String(b.tenant_name || '').slice(0, 100),
        submitted_at: at, last_activity: at, channel: 'portal', text, photos: [], photo_note: null,
        conversation: [{ role: 'tenant', text, at }], status: 'new', visitor, rev: 0,
      };
      await triageRequest(r, RULES, { loadAdjust: {} }); // instant code triage: safety steps go out now
      const issue = await gh.createIssue({ title: `New request — Unit ${u.unit}`, body: 'Creating…', labels: [LABELS.ticket] });
      r.id = ticketId(issue.number);
      r.issue_number = issue.number;
      if (r.work_order) r.work_order.number = `WO-26-${r.id}`;
      return ok(shown(await save(r, { runAi: true })));
    }

    if (op === 'unit') {
      const u = unitInfo(req.query?.unit);
      if (!u) return fail(400, 'Unknown unit number.');
      const mine = (await gh.listTickets({ max: 300 })).map(requestFromIssue).filter((r) => r && r.unit === u.unit);
      return ok(mine.map(shown));
    }

    if (op === 'list') return ok((await gh.listTickets({ max: 300 })).map(requestFromIssue).filter(Boolean).map(shown));

    const r = await load(req.query?.id ?? b.id);
    if (!tenantOwns(r)) return fail(404, 'Not found');

    if (op === 'get') return ok(shown(r));

    if (op === 'reply') {
      const text = String(b.text || '').trim().slice(0, 5000);
      if (!text) return fail(400, 'Empty reply');
      if ((r.conversation || []).filter((m) => m.role === 'tenant').length >= MAX_TENANT_MESSAGES) return fail(429, 'This request has many messages already. Please call the office.');
      const { action } = await handleTenantMessage(r, text, { settings: RULES, ctx: { loadAdjust: {} }, now: at });
      return ok(shown(await save(r, { runAi: action === 'retriaged' || action === 'reopened' })));
    }

    if (op === 'decision') {
      const err = applyDecision(r, b, at);
      if (err) return fail(err.code, err.error);
      return ok(shown(await save(r)));
    }
    if (op === 'reopen') {
      // Code re-triages at once (the request is back under "Needs you now"); then Claude re-triages it.
      const err = await reopenRequest(r, { note: b.note, now: at, settings: RULES, ctx: { loadAdjust: {} } });
      if (err) return fail(err.code, err.error);
      return ok(shown(await save(r, { runAi: true })));
    }
    if (op === 'complete') {
      const err = completeRequest(r, { note: String(b.note || '').trim().slice(0, 2000), now: at });
      if (err) return fail(409, err);
      return ok(shown(await save(r)));
    }
    if (op === 'read') {
      markRead(r);
      return ok(shown(await save(r)));
    }
    return fail(404, 'Unknown operation');
  } catch (e) {
    if (e.status) return fail(502, `Could not reach GitHub (${e.status}). Please try again.`);
    throw e;
  }
}
