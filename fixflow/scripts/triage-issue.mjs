// GitHub Action step (.github/workflows/fixflow-triage.yml): triage one live ticket with Claude.
// A ticket is a GitHub issue labeled `needs-ai` (src/tickets.js). This runs FixFlow's own pipeline
// (src/triage.js) with the claude-cli provider: Claude Code with every tool turned off, signed in with the
// CLAUDE_CODE_OAUTH_TOKEN secret. Code still enforces the safety net, the technician choice and draft-only
// work orders, exactly as in the app. If Claude fails, the instant code triage stays and the issue is
// labeled `ai-failed`.
// Model: always Claude Sonnet 5.5 (LIVE_MODEL). No setting changes it, and after each call the models Claude
// Code reports it used are checked: a result from any other model is thrown away (code triage kept,
// `ai-failed`).
// Budget: at most 400,000 Claude tokens a calendar month (UTC), input incl. cache plus output, summed over
// all tickets. FIXFLOW_MONTHLY_TOKEN_BUDGET can lower that ceiling, never raise it. Before each run the
// script reserves room for this run and for every other ticket still waiting for Claude; if the month's usage
// plus those reservations would pass the budget, Claude is not called, the instant code triage stays and the
// issue is labeled `ai-budget`.
import { pathToFileURL } from 'node:url';
import { triageRequest, DEFAULT_SETTINGS } from '../src/triage.js';
import { githubClient, issueFields, requestFromIssue, LABELS, monthOf, runTokens, tokensUsedInMonth } from '../src/tickets.js';

export const LIVE_MODEL = 'claude-sonnet-5-5';
export const ALLOWED_MODELS = [LIVE_MODEL];
export const MAX_MONTHLY_TOKENS = 400_000;
export const DEFAULT_MONTHLY_TOKEN_BUDGET = MAX_MONTHLY_TOKENS;

/** The monthly token budget: the environment's number, if lower; never above MAX_MONTHLY_TOKENS. */
export function parseBudget(value) {
  const v = String(value ?? '').trim().toLowerCase().replace(/[,_\s]/g, '');
  const n = Number(v);
  if (!v || !Number.isFinite(n) || n < 0) return MAX_MONTHLY_TOKENS;
  return Math.min(n, MAX_MONTHLY_TOKENS);
}

/**
 * Tokens to set aside for one Claude run on a ticket, before it happens: the most a run has needed (live
 * tickets so far: 11,000-21,000 tokens) with room to spare, plus the ticket's own text, counted generously
 * because a run can make two calls.
 */
export function reserveFor(r) {
  const chars = [r?.text, ...(r?.conversation || []).map((m) => m.text)].reduce((n, t) => n + String(t || '').length, 0);
  return 30_000 + Math.ceil(chars / 2);
}
const modelAllowed = (m, allowed) => allowed.some((a) => m === a || m.startsWith(`${a}-`) || m.startsWith(`${a}[`));
const fmtInt = (n) => Number(n).toLocaleString('en-US');

const fence = (t) => `~~~text\n${String(t || '').replace(/~~~/g, '~ ~ ~').slice(0, 3000)}\n~~~`;
const plain = (t) => String(t || '').replace(/[@#]/g, (c) => `${c}​`);

function triageComment(r) {
  const t = r.triage || {};
  const wo = r.work_order;
  const reply = [...(r.conversation || [])].reverse().find((m) => m.role === 'agent');
  return [
    `**Claude triaged this ticket:** ${t.priority} · ${t.category} · ${r.status}${t.safety_critical ? ' · safety-critical' : ''}`,
    t.summary ? `\n${plain(t.summary)}` : '',
    wo ? `\nDraft work order ${wo.number}${wo.technician_id ? ` for technician ${wo.technician_id}` : ''}. Nothing is dispatched until the manager approves it on the website.` : '\nNo work order yet: waiting for the tenant to answer.',
    reply ? `\n**Reply to the tenant**\n${fence(reply.text)}` : '',
  ].join('\n');
}

/**
 * Re-triage issue #number with Claude and write the result back. Returns { result, ... }.
 * If the ticket changes while Claude is working (the tenant replied, the manager acted), start over
 * with the fresh ticket; if the manager has already decided, leave their decision alone.
 */
export async function triageIssue({ number, token, repo, settings, fetchImpl, baseUrl, missingCredential = null, budget = Infinity, now = () => new Date(), reserve = reserveFor, allowedModels = null, log = console.log }) {
  const gh = githubClient({ token, repo, baseUrl, fetchImpl });
  const month = monthOf(now());
  for (let attempt = 1; attempt <= 3; attempt++) {
    const issue = await gh.getIssue(number);
    const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
    if (!labels.includes(LABELS.needsAi)) return { result: 'nothing to do' };
    const r = requestFromIssue(issue);
    if (!r) return { result: 'not a FixFlow ticket' };
    if (r.decision) {
      await gh.updateIssue(number, issueFields(r, { aiFailed: r.ai_failed }));
      return { result: 'manager already decided' };
    }

    // Monthly token budget: what Claude used this month, plus room for this run and for every other ticket
    // still waiting for Claude (their runs may be happening right now), must stay within the budget.
    if (!missingCredential && Number.isFinite(budget)) {
      const recent = (await gh.listTickets({ since: `${month}-01T00:00:00Z`, max: 1000 })).map(requestFromIssue).filter(Boolean);
      const used = tokensUsedInMonth(recent, month);
      const others = recent.filter((x) => x.ai_pending && x.issue_number !== number).reduce((n, x) => n + reserve(x), 0);
      const mine = reserve(r);
      if (used >= budget || used + others + mine > budget) {
        const latest = requestFromIssue(await gh.getIssue(number));
        if (!latest || latest.rev !== r.rev) { log(`Ticket ${number} changed meanwhile; starting over.`); continue; }
        await gh.updateIssue(number, issueFields({ ...latest, rev: latest.rev + 1 }, { aiBudget: true }));
        await gh.comment(number, `**Claude was not run: this month's Claude token budget is used up** (${fmtInt(used)} of ${fmtInt(budget)} tokens used in ${month}, and this run could need up to ${fmtInt(mine)} more${others ? `, with ${fmtInt(others)} set aside for other tickets in progress` : ''}). The instant triage by code stays in place (safety net, technician, draft work order), and the manager reviews it as usual. The budget resets on the 1st of the month (UTC).`);
        return { result: 'budget reached', used, budget, reserved: others + mine };
      }
    }

    let work = null;
    let error = missingCredential;
    if (!error) {
      work = structuredClone(r);
      await triageRequest(work, settings, { loadAdjust: {} });
      if ((work.checks?.escalation_reasons || []).some((x) => x.startsWith('AI step failed'))) error = String(work.llm?.raw_output || 'unknown error').slice(0, 300);
      // Only the allowed model may decide: Claude Code reports every model it called.
      const other = (work.llm?.models_used || []).filter((m) => allowedModels && !modelAllowed(m, allowedModels));
      if (!error && other.length) error = `Claude Code used ${other.join(', ')} instead of ${allowedModels.join(' or ')}, so its triage was not used.`;
    }

    const latest = requestFromIssue(await gh.getIssue(number));
    if (!latest || latest.rev !== r.rev) { log(`Ticket ${number} changed while Claude was working; starting over.`); continue; }

    if (error) {
      // Keep the instant code triage (safety steps already went out) and tell the manager.
      const keep = { ...latest, ai_error: error, rev: latest.rev + 1 };
      const spent = work ? runTokens(work.llm) : 0;
      if (spent) keep.ai_usage = { ...(latest.ai_usage || {}), [month]: ((latest.ai_usage || {})[month] || 0) + spent };
      await gh.updateIssue(number, issueFields(keep, { aiFailed: true }));
      await gh.comment(number, `**Claude could not triage this ticket.** The instant triage by code stays in place (safety net, technician, draft work order).\n\nReason:\n${fence(error)}`);
      return { result: 'ai failed', error };
    }

    delete work.ai_error;
    work.ai_usage = { ...(r.ai_usage || {}), [month]: ((r.ai_usage || {})[month] || 0) + runTokens(work.llm) };
    work.rev = r.rev + 1;
    await gh.updateIssue(number, issueFields(work, {}));
    await gh.comment(number, triageComment(work));
    return { result: 'triaged', priority: work.triage.priority, status: work.status };
  }
  return { result: 'gave up: the ticket kept changing' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const number = Number(process.env.ISSUE_NUMBER);
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  // Claude runs with no tools, but it still never needs these: keep them out of its environment.
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  // An API key would take priority over the subscription token, so make sure none is set.
  delete process.env.ANTHROPIC_API_KEY;
  // The model is fixed in code; a FIXFLOW_MODEL setting is ignored.
  if (process.env.FIXFLOW_MODEL && process.env.FIXFLOW_MODEL !== LIVE_MODEL) console.log(`FIXFLOW_MODEL=${process.env.FIXFLOW_MODEL} is ignored: live tickets always use ${LIVE_MODEL}.`);
  const settings = { ...DEFAULT_SETTINGS, provider: 'claude-cli', model: LIVE_MODEL, effort: process.env.FIXFLOW_EFFORT || 'low', prompt_version: 'v2' };
  const missingCredential = process.env.CLAUDE_CODE_OAUTH_TOKEN ? null : 'The CLAUDE_CODE_OAUTH_TOKEN secret is not set in this repository (Settings → Secrets and variables → Actions).';
  const budget = parseBudget(process.env.FIXFLOW_MONTHLY_TOKEN_BUDGET);
  const out = await triageIssue({ number, token, repo, settings, missingCredential, budget, allowedModels: ALLOWED_MODELS });
  console.log(JSON.stringify(out));
  if (out.result === 'ai failed') process.exit(1);
}
