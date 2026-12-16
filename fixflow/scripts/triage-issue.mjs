// GitHub Action step (.github/workflows/fixflow-triage.yml): triage one live ticket with Claude.
// A ticket is a GitHub issue labeled `needs-ai` (src/tickets.js). This runs FixFlow's own pipeline
// (src/triage.js) with the claude-cli provider: Claude Code with every tool turned off, signed in with the
// CLAUDE_CODE_OAUTH_TOKEN secret. Code still enforces the safety net, the technician choice and draft-only
// work orders, exactly as in the app. If Claude fails, the instant code triage stays and the issue is
// labeled `ai-failed`.
import { pathToFileURL } from 'node:url';
import { triageRequest, DEFAULT_SETTINGS } from '../src/triage.js';
import { githubClient, issueFields, requestFromIssue, LABELS } from '../src/tickets.js';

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
export async function triageIssue({ number, token, repo, settings, fetchImpl, baseUrl, missingCredential = null, log = console.log }) {
  const gh = githubClient({ token, repo, baseUrl, fetchImpl });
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

    let work = null;
    let error = missingCredential;
    if (!error) {
      work = structuredClone(r);
      await triageRequest(work, settings, { loadAdjust: {} });
      if ((work.checks?.escalation_reasons || []).some((x) => x.startsWith('AI step failed'))) error = String(work.llm?.raw_output || 'unknown error').slice(0, 300);
    }

    const latest = requestFromIssue(await gh.getIssue(number));
    if (!latest || latest.rev !== r.rev) { log(`Ticket ${number} changed while Claude was working; starting over.`); continue; }

    if (error) {
      // Keep the instant code triage (safety steps already went out) and tell the manager.
      const keep = { ...latest, ai_error: error, rev: latest.rev + 1 };
      await gh.updateIssue(number, issueFields(keep, { aiFailed: true }));
      await gh.comment(number, `**Claude could not triage this ticket.** The instant triage by code stays in place (safety net, technician, draft work order).\n\nReason:\n${fence(error)}`);
      return { result: 'ai failed', error };
    }

    delete work.ai_error;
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
  const settings = { ...DEFAULT_SETTINGS, provider: 'claude-cli', model: process.env.FIXFLOW_MODEL || DEFAULT_SETTINGS.model, effort: process.env.FIXFLOW_EFFORT || 'low', prompt_version: 'v2' };
  const missingCredential = process.env.CLAUDE_CODE_OAUTH_TOKEN ? null : 'The CLAUDE_CODE_OAUTH_TOKEN secret is not set in this repository (Settings → Secrets and variables → Actions).';
  const out = await triageIssue({ number, token, repo, settings, missingCredential });
  console.log(JSON.stringify(out));
  if (out.result === 'ai failed') process.exit(1);
}
