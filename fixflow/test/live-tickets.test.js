// Live tickets: tenant requests from the online site become GitHub issues (src/tickets.js, src/live.js,
// api/tickets.js) and a GitHub Action re-triages them with Claude (scripts/triage-issue.mjs).
// GitHub is replaced by an in-memory fake (test/helpers/fake-github.js) and Claude by a stand-in CLI
// (test/helpers/fake-ai.js), so these tests need no network, token or Claude account.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { handleTickets } from '../src/live.js';
import { issueFields, requestFromIssue, rateLimitReason, LABELS, tokensUsedInMonth, monthOf } from '../src/tickets.js';
import { triageIssue, parseBudget, reserveFor, LIVE_MODEL, ALLOWED_MODELS, MAX_MONTHLY_TOKENS, DEFAULT_MONTHLY_TOKEN_BUDGET } from '../scripts/triage-issue.mjs';
import { readFileSync } from 'node:fs';
import { fakeGitHub } from './helpers/fake-github.js';
import { useFakeAi, FAKE_AI_SUPPORTED } from './helpers/fake-ai.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASS = 'test-manager-passcode';
const NIGHT = '2026-12-16T23:10:00-05:00'; // Wednesday 11:10 pm
const DAY = '2026-12-15T10:00:00-05:00'; // Tuesday 10 am
const ROUTINE = { needs_followup: false, followup_questions: [], category: 'interior', issue_tag: 'cabinet_door', secondary_tags: [], priority: 'P4', guideline_ref: '', safety_critical: false, safety_reasons: [], confidence: 0.95, summary: 'Cabinet door off its hinge', reasoning: 'Nothing urgent.', tenant_reply: 'Thanks, we will fix the cabinet door at a routine visit.', injection_suspected: false };

function site({ env = {}, now = NIGHT, gh = fakeGitHub({ start: now }) } = {}) {
  const fullEnv = { FIXFLOW_GITHUB_TOKEN: 'test-token', FIXFLOW_REPO: gh.repo, MANAGER_PASSCODE: PASS, ...env };
  const call = (method, query, body = {}, { ip = '10.0.0.1', manager = false, passcode } = {}) => handleTickets(
    { method, query, body, headers: manager || passcode ? { 'x-fixflow-manager': passcode ?? PASS } : {}, ip },
    { env: fullEnv, fetchImpl: gh.fetch, now: () => now },
  );
  return { gh, call, create: (unit, text, opts) => call('POST', { op: 'create' }, { unit, tenant_name: 'Test Tenant', text }, opts) };
}
const issueOf = (gh, id) => gh.issues.get(Number(String(id).replace('GH-', '')));
const labelsOf = (gh, id) => issueOf(gh, id).labels;

test('status: the site says whether live tickets are set up', async () => {
  const off = await handleTickets({ method: 'GET', query: { op: 'status' }, headers: {} }, { env: {} });
  assert.deepEqual(off.body, { live: false, manager_login: false, ai: null });
  const notSetUp = await handleTickets({ method: 'POST', query: { op: 'create' }, body: { unit: '304', text: 'Leak' }, headers: {} }, { env: {} });
  assert.equal(notSetUp.status, 503);
  const on = await site().call('GET', { op: 'status' });
  assert.equal(on.body.live, true);
  assert.equal(on.body.manager_login, true);
});

test('a new ticket becomes an issue at once, with code triage and the label that starts Claude', async () => {
  const { gh, create } = site();
  const res = await create('304', 'I smell gas in my kitchen near the stove. @octocat #12');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const r = res.body;
  assert.equal(r.id, 'GH-1');
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1', 'the code safety net runs before any AI');
  assert.match(r.conversation.at(-1).text, /^If you smell gas/, 'the tenant gets the safety steps in the first reply');
  assert.equal(r.work_order.status, 'draft', 'nothing is dispatched');
  assert.equal(r.ai_pending, true);
  assert.equal(r.visitor, undefined, 'the visitor hash never leaves the server');

  const issue = issueOf(gh, r.id);
  assert.match(issue.title, /^\[P1\] .*Unit 304$/);
  for (const l of [LABELS.ticket, 'priority:P1', 'category:gas', 'status:escalated', LABELS.needsAi]) assert.ok(issue.labels.includes(l), l);
  assert.ok(gh.events.some((e) => e.issue === 1 && e.label === LABELS.needsAi && e.by === 'add'), 'needs-ai is added on its own, which starts the Action');
  const readable = issue.body.split('<!--')[0];
  assert.ok(readable.includes('~~~text\nI smell gas in my kitchen near the stove. @octocat #12\n~~~'), 'tenant text only inside a fenced block');
  assert.equal(readable.replace(/~~~text[\s\S]*?~~~/g, '').includes('@octocat'), false, 'no live @mention outside the fence');
  assert.equal(requestFromIssue(issue).text, r.text, 'the full request round-trips through the issue');
});

test('the open form checks its input and limits how many tickets one visitor or the site can create', async () => {
  const { create } = site({ env: { TICKETS_PER_VISITOR_PER_HOUR: '2', TICKETS_PER_HOUR: '3' } });
  assert.equal((await create('304', '  ')).status, 400);
  assert.equal((await create('999', 'Leak under the sink')).status, 400);
  assert.equal((await create('304', 'Leak under the sink', { ip: '1.1.1.1' })).status, 200);
  assert.equal((await create('305', 'Door sticks', { ip: '1.1.1.1' })).status, 200);
  const third = await create('306', 'Window drafty', { ip: '1.1.1.1' });
  assert.equal(third.status, 429, 'a third ticket from the same visitor in an hour is refused');
  assert.equal((await create('307', 'Dripping tap', { ip: '2.2.2.2' })).status, 200, 'another visitor can still file');
  assert.equal((await create('308', 'Loose railing', { ip: '3.3.3.3' })).status, 429, 'the site-wide hourly cap holds');
});

// Issue #25: the limit used the machine clock while the test (and the fake GitHub) used a simulated one,
// so the test above only passed within an hour of 10 am on Dec 16, 2026. These pin the limit to one clock.
test('an hour later, the same visitor can file again', async () => {
  const gh = fakeGitHub({ start: NIGHT });
  const env = { TICKETS_PER_VISITOR_PER_HOUR: '2', TICKETS_PER_HOUR: '30' };
  const first = site({ env, now: NIGHT, gh });
  assert.equal((await first.create('304', 'Leak under the sink', { ip: '1.1.1.1' })).status, 200);
  assert.equal((await first.create('305', 'Door sticks', { ip: '1.1.1.1' })).status, 200);
  assert.equal((await first.create('306', 'Window drafty', { ip: '1.1.1.1' })).status, 429, 'refused within the hour');
  const later = site({ env, now: '2026-12-17T00:15:00-05:00', gh }); // 65 minutes later
  assert.equal((await later.create('306', 'Window drafty', { ip: '1.1.1.1' })).status, 200, 'allowed once the hour has passed');
});

test('the hourly limit holds on any date, not only the day the test was written', async () => {
  for (const now of ['2026-12-16T10:30:00-05:00', '2027-03-02T14:00:00-05:00', '2030-07-15T08:45:00-04:00']) {
    const { create } = site({ env: { TICKETS_PER_VISITOR_PER_HOUR: '2', TICKETS_PER_HOUR: '30' }, now });
    assert.equal((await create('304', 'Leak under the sink', { ip: '9.9.9.9' })).status, 200, now);
    assert.equal((await create('305', 'Door sticks', { ip: '9.9.9.9' })).status, 200, now);
    assert.equal((await create('306', 'Window drafty', { ip: '9.9.9.9' })).status, 429, now);
  }
});

test('rateLimitReason counts only issues from the hour before the given time', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  const issues = [1, 2, 3].map((m) => ({ created_at: new Date(now - m * 60e3).toISOString() }));
  assert.match(rateLimitReason(issues, { now, perHour: 3 }), /too many new requests/);
  assert.equal(rateLimitReason(issues, { now: now + 2 * 3600e3, perHour: 3 }), null, 'two hours later they no longer count');
});

test('tenants see only their own unit\'s tickets; manager actions need the passcode', async () => {
  const { call, create } = site();
  const a = (await create('304', 'Leak under the sink')).body;
  await create('512', 'Door sticks');
  assert.deepEqual((await call('GET', { op: 'unit', unit: '304' })).body.map((r) => r.id), [a.id]);
  assert.equal((await call('GET', { op: 'get', id: a.id, unit: '304' })).status, 200);
  assert.equal((await call('GET', { op: 'get', id: a.id, unit: '512' })).status, 404, 'another unit cannot open it');
  assert.equal((await call('POST', { op: 'reply' }, { id: a.id, unit: '512', text: 'hi' })).status, 404);

  assert.equal((await call('GET', { op: 'list' })).status, 401);
  assert.equal((await call('GET', { op: 'list' }, {}, { passcode: 'wrong' })).status, 401);
  assert.equal((await call('POST', { op: 'decision' }, { id: a.id, action: 'approve' })).status, 401);
  assert.equal((await call('POST', { op: 'login' }, {}, { manager: true })).status, 200);
  assert.equal((await call('GET', { op: 'list' }, {}, { manager: true })).body.length, 2);

  const noPass = site({ env: { MANAGER_PASSCODE: '' } });
  assert.equal((await noPass.call('GET', { op: 'list' }, {}, { manager: true })).status, 403, 'no passcode set: manager actions are off');
});

test('the manager approves, then marks the job done; the issue follows', async () => {
  const { gh, call, create } = site({ now: DAY });
  const r = (await create('214', 'The cabinet door under my sink came off its hinge.')).body;
  assert.equal(r.status, 'awaiting_approval');
  const approved = await call('POST', { op: 'decision' }, { id: r.id, action: 'approve' }, { manager: true });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.work_order.status, 'approved');
  assert.ok(labelsOf(gh, r.id).includes('status:approved'));
  assert.ok(labelsOf(gh, r.id).includes(LABELS.needsAi), 'a pending Claude run is left to finish (it will not override the decision)');
  assert.equal((await call('POST', { op: 'decision' }, { id: r.id, action: 'approve' }, { manager: true })).status, 409);

  const done = await call('POST', { op: 'complete' }, { id: r.id, note: 'Hinge replaced.' }, { manager: true });
  assert.equal(done.body.status, 'completed');
  assert.equal(issueOf(gh, r.id).state, 'closed');
  assert.equal(issueOf(gh, r.id).state_reason, 'completed');

  const gas = (await create('214', 'Strong gas smell in the hallway.')).body;
  const reject = await call('POST', { op: 'decision' }, { id: gas.id, action: 'reject' }, { manager: true });
  assert.equal(reject.status, 400, 'rejecting an emergency needs a note');
});

test('closing the issue on GitHub marks the job done in the app', async () => {
  const { gh, call, create } = site({ now: DAY });
  const r = (await create('214', 'The cabinet door under my sink came off its hinge.')).body;
  const issue = issueOf(gh, r.id);
  issue.state = 'closed'; issue.state_reason = 'completed'; issue.closed_at = '2026-12-15T16:00:00Z';
  const seen = (await call('GET', { op: 'unit', unit: '214' })).body[0];
  assert.equal(seen.status, 'completed');
  assert.equal(seen.work_order.status, 'completed');
  assert.equal(seen.closed_on_github, true);
  const runsBefore = gh.events.filter((e) => e.issue === issue.number && e.label === LABELS.needsAi).length;
  const reply = await call('POST', { op: 'reply' }, { id: r.id, unit: '214', text: 'Thanks, all good now.' });
  assert.equal(reply.body.status, 'completed', 'a thank-you is recorded, not re-triaged');
  assert.equal(gh.events.filter((e) => e.issue === issue.number && e.label === LABELS.needsAi).length, runsBefore, 'no new Claude run');
  assert.equal(issue.state, 'closed', 'the issue stays closed');
});

test('a tenant answering a follow-up question starts a new Claude run', async () => {
  const { gh, call, create } = site({ now: DAY });
  const r = (await create('214', "There's water on the floor.")).body;
  assert.equal(r.status, 'needs_info', 'code asks where the water is coming from');
  issueOf(gh, r.id).labels = issueOf(gh, r.id).labels.filter((l) => l !== LABELS.needsAi); // the first Claude run finished
  const before = gh.events.filter((e) => e.label === LABELS.needsAi).length;
  const res = await call('POST', { op: 'reply' }, { id: r.id, unit: '214', text: 'A small puddle under the kitchen sink, I wiped it up yesterday and it is back.' });
  assert.equal(res.status, 200);
  assert.equal(res.body.ai_pending, true);
  assert.equal(gh.events.filter((e) => e.label === LABELS.needsAi).length, before + 1);
});

// ---- the GitHub Action script ----

async function fileTicket(text, now = DAY) {
  const s = site({ now });
  const r = (await s.create('214', text)).body;
  return { ...s, r, run: (settings, extra = {}) => triageIssue({ number: r.issue_number, token: 'actions-token', repo: s.gh.repo, settings, fetchImpl: s.gh.fetch, log: () => {}, ...extra }) };
}

test('the Action re-triages a ticket with Claude and writes the result back', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE);
  const { gh, r, run } = await fileTicket('The cabinet door under my sink came off its hinge.');
  const out = await run(settings);
  assert.equal(out.result, 'triaged');
  const issue = issueOf(gh, r.id);
  assert.ok(!issue.labels.includes(LABELS.needsAi), 'needs-ai is removed when done');
  const after = requestFromIssue(issue);
  assert.equal(after.llm.provider, 'claude-cli');
  assert.equal(after.triage.summary, 'Cabinet door off its hinge');
  assert.equal(after.conversation.at(-1).text, ROUTINE.tenant_reply, 'Claude\'s reply is added to the conversation');
  assert.equal(after.work_order.status, 'draft');
  assert.equal(after.rev, r.rev + 1);
  const comment = gh.comments.find((c) => c.issue === issue.number).body;
  assert.match(comment, /Claude triaged this ticket:\*\* P4 · interior · awaiting_approval/);
  assert.match(comment, /Nothing is dispatched until the manager approves/);
  assert.equal((await run(settings)).result, 'nothing to do', 'a second run has nothing to do');
});

test('the Action cannot lower a hazard: code keeps a gas smell at P1 even if Claude calls it routine', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE);
  const { gh, r, run } = await fileTicket('There is a strong rotten egg smell in my kitchen.', NIGHT);
  assert.equal((await run(settings)).result, 'triaged');
  const after = requestFromIssue(issueOf(gh, r.id));
  assert.equal(after.triage.priority, 'P1');
  assert.equal(after.status, 'escalated');
  assert.ok(issueOf(gh, r.id).labels.includes('priority:P1'));
});

test('if Claude fails, the code triage stays and the issue is labeled ai-failed', async (t) => {
  const prev = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = path.join(ROOT, 'no-such-claude');
  t.after(() => { if (prev === undefined) delete process.env.CLAUDE_BIN; else process.env.CLAUDE_BIN = prev; });
  const { gh, r, run } = await fileTicket('There is a strong rotten egg smell in my kitchen.', NIGHT);
  const out = await run({ provider: 'claude-cli', model: 'claude-opus-5-5', effort: 'low', prompt_version: 'v2' });
  assert.equal(out.result, 'ai failed');
  const issue = issueOf(gh, r.id);
  assert.ok(issue.labels.includes(LABELS.aiFailed));
  assert.ok(!issue.labels.includes(LABELS.needsAi));
  const kept = requestFromIssue(issue);
  assert.equal(kept.triage.priority, 'P1');
  assert.equal(kept.triage.summary, r.triage.summary, 'the instant code triage is kept, not "triage failed"');
  assert.ok(kept.ai_error);
  assert.match(gh.comments.at(-1).body, /Claude could not triage this ticket/);

  const noToken = await fileTicket('The cabinet door under my sink came off its hinge.');
  const missing = await noToken.run({ provider: 'claude-cli' }, { missingCredential: 'The CLAUDE_CODE_OAUTH_TOKEN secret is not set.' });
  assert.equal(missing.result, 'ai failed');
  assert.match(noToken.gh.comments.at(-1).body, /CLAUDE_CODE_OAUTH_TOKEN/);
});

test('the Action never overrides the manager, and starts over if the ticket changed meanwhile', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE);
  const decided = await fileTicket('The cabinet door under my sink came off its hinge.');
  await decided.call('POST', { op: 'decision' }, { id: decided.r.id, action: 'approve' }, { manager: true });
  assert.equal((await decided.run(settings)).result, 'manager already decided');
  const after = requestFromIssue(issueOf(decided.gh, decided.r.id));
  assert.equal(after.status, 'approved');
  assert.ok(!issueOf(decided.gh, decided.r.id).labels.includes(LABELS.needsAi));

  // The tenant writes again while Claude is working: the first result is thrown away and the run redone.
  const busy = await fileTicket('The cabinet door under my sink came off its hinge.');
  let gets = 0;
  const fetchImpl = async (url, init = {}) => {
    if ((init.method || 'GET') === 'GET' && /\/issues\/\d+$/.test(url) && ++gets === 2) {
      await busy.call('POST', { op: 'reply' }, { id: busy.r.id, unit: '214', text: 'Also the hinge screw is missing.' });
    }
    return busy.gh.fetch(url, init);
  };
  assert.equal((await busy.run(settings, { fetchImpl })).result, 'triaged');
  assert.ok(gets >= 4, 'the run read the ticket again and started over');
  const final = requestFromIssue(issueOf(busy.gh, busy.r.id));
  assert.ok(final.conversation.some((m) => m.text === 'Also the hinge screw is missing.'), 'the tenant\'s new message is kept');
  assert.equal(final.conversation.at(-1).text, ROUTINE.tenant_reply);
});

// Issue #24: the manager reopens a decided ticket.
test('the manager reopens a done ticket: passcode and note needed, the issue reopens and Claude runs again', async () => {
  const { gh, call, create } = site({ now: DAY });
  const r = (await create('214', 'The cabinet door under my sink came off its hinge.')).body;
  await call('POST', { op: 'decision' }, { id: r.id, action: 'approve' }, { manager: true });
  await call('POST', { op: 'complete' }, { id: r.id }, { manager: true });
  assert.equal(issueOf(gh, r.id).state, 'closed');
  issueOf(gh, r.id).labels = issueOf(gh, r.id).labels.filter((l) => l !== LABELS.needsAi); // earlier Claude run finished

  assert.equal((await call('POST', { op: 'reopen' }, { id: r.id, note: 'Hinge fell off again.' })).status, 401, 'needs the passcode');
  assert.equal((await call('POST', { op: 'reopen' }, { id: r.id }, { manager: true })).status, 400, 'needs a note');
  const before = gh.events.filter((e) => e.label === LABELS.needsAi).length;
  const res = await call('POST', { op: 'reopen' }, { id: r.id, note: 'Hinge fell off again, tenant called.' }, { manager: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.status, 'escalated');
  assert.equal(res.body.reopened.by, 'manager');
  assert.equal(res.body.work_order.status, 'draft');
  assert.equal(issueOf(gh, r.id).state, 'open', 'the closed issue is reopened');
  assert.ok(labelsOf(gh, r.id).includes('status:escalated'));
  assert.equal(gh.events.filter((e) => e.label === LABELS.needsAi).length, before + 1, 'a new Claude run starts');
  assert.equal((await call('POST', { op: 'reopen' }, { id: r.id, note: 'again' }, { manager: true })).status, 409);
});

test('after a manager reopen, Claude\'s re-triage cannot drop the ticket out of "Needs you now"', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE);
  const { gh, r, run, call } = await fileTicket('The cabinet door under my sink came off its hinge.');
  await call('POST', { op: 'decision' }, { id: r.id, action: 'approve' }, { manager: true });
  await call('POST', { op: 'reopen' }, { id: r.id, note: 'Tenant called: the panel behind the cabinet is popping.' }, { manager: true });
  assert.equal((await run(settings)).result, 'triaged', 'Claude calls it a routine cabinet door');
  const after = requestFromIssue(issueOf(gh, r.id));
  assert.equal(after.triage.priority, 'P4');
  assert.equal(after.status, 'escalated', 'still with the manager');
  assert.match(after.checks.escalation_reasons[0], /^Reopened by the manager/);
});

// ---- live model and the monthly Claude token budget ----

test('live tickets use only Sonnet 5.5, and the monthly budget can never go above 400,000 tokens', () => {
  assert.equal(LIVE_MODEL, 'claude-sonnet-5-5');
  assert.deepEqual(ALLOWED_MODELS, ['claude-sonnet-5-5']);
  assert.equal(MAX_MONTHLY_TOKENS, 400000);
  assert.equal(DEFAULT_MONTHLY_TOKEN_BUDGET, 400000);
  assert.equal(parseBudget(undefined), 400000);
  assert.equal(parseBudget(''), 400000);
  assert.equal(parseBudget('250000'), 250000, 'a lower budget is allowed');
  assert.equal(parseBudget('1,000,000'), 400000, 'a higher one is capped');
  assert.equal(parseBudget('unlimited'), 400000, '"unlimited" is not an option');
  assert.equal(parseBudget('lots'), 400000, 'an unreadable value falls back to the cap, never to no limit');
  assert.equal(reserveFor({ text: 'x'.repeat(1000), conversation: [{ text: 'x'.repeat(1000) }] }), 31000);
  const wf = readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'fixflow-triage.yml'), 'utf8');
  assert.doesNotMatch(wf, /FIXFLOW_MODEL:/, 'no workflow setting can change the model');
  assert.match(wf, /FIXFLOW_MONTHLY_TOKEN_BUDGET: \$\{\{ vars\.FIXFLOW_MONTHLY_TOKEN_BUDGET \|\| '400000' \}\}/);
  const script = readFileSync(path.join(ROOT, 'scripts', 'triage-issue.mjs'), 'utf8');
  assert.match(script, /model: LIVE_MODEL,/, 'the Action always asks for Sonnet 5.5');
  assert.match(script, /allowedModels: ALLOWED_MODELS/, 'and checks the model Claude Code actually used');
  assert.equal(monthOf(new Date('2026-12-31T23:30:00Z')), '2026-12');
  assert.equal(tokensUsedInMonth([{ ai_usage: { '2026-11': 900, '2026-12': 100 } }, { ai_usage: { '2026-12': 50 } }, {}], '2026-12'), 150, 'only this month counts');
});

test('the Action records the tokens each Claude run used on the ticket, by month', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE); // the stand-in reports 10 tokens in and 10 out
  const { gh, r, run } = await fileTicket('The cabinet door under my sink came off its hinge.');
  assert.equal((await run(settings, { budget: 400000, now: () => new Date(DAY) })).result, 'triaged');
  assert.deepEqual(requestFromIssue(issueOf(gh, r.id)).ai_usage, { '2026-12': 20 });
});

test('once the month\'s token budget is used up, the Action keeps the code triage and does not run Claude; a new month starts fresh', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE);
  const s = site({ now: DAY });
  const runFor = (r, now = DAY) => triageIssue({ number: r.issue_number, token: 'actions-token', repo: s.gh.repo, settings, fetchImpl: s.gh.fetch, log: () => {}, budget: 20, reserve: () => 0, now: () => new Date(now) });
  const a = (await s.create('214', 'The cabinet door under my sink came off its hinge.')).body;
  assert.equal((await runFor(a)).result, 'triaged', 'the first ticket uses the whole budget (20 tokens)');

  const b = (await s.create('305', 'The hinge on my hallway closet door squeaks when I open it.')).body;
  const out = await runFor(b);
  assert.equal(out.result, 'budget reached');
  assert.equal(out.used, 20);
  const issue = issueOf(s.gh, b.id);
  assert.ok(issue.labels.includes(LABELS.aiBudget), 'labeled ai-budget');
  assert.ok(!issue.labels.includes(LABELS.needsAi), 'needs-ai removed, so the Action stops');
  const after = requestFromIssue(issue);
  assert.equal(after.ai_budget, true);
  assert.equal(after.llm.provider, 'rules', 'the instant code triage stays');
  assert.ok(!after.ai_usage, 'no Claude tokens were spent on it');
  assert.match(s.gh.comments.filter((c) => c.issue === issue.number).at(-1).body, /budget is used up\*\* \(20 of 20 tokens used in 2026-12/);

  // The label stays while the manager works on it...
  assert.equal((await s.call('POST', { op: 'read' }, { id: b.id }, { manager: true })).status, 200);
  assert.ok(issueOf(s.gh, b.id).labels.includes(LABELS.aiBudget));
  // ...and when the tenant writes again in January, Claude runs on the new month's budget.
  const reply = await s.call('POST', { op: 'reply' }, { id: b.id, unit: '305', text: 'It is the hallway closet, only the top hinge squeaks.' });
  assert.equal(reply.body.ai_pending, true);
  assert.equal((await runFor(b, '2027-01-05T10:00:00-05:00')).result, 'triaged');
  const jan = requestFromIssue(issueOf(s.gh, b.id));
  assert.equal(jan.ai_budget, false);
  assert.deepEqual(jan.ai_usage, { '2027-01': 20 });
});

test('the budget is never overshot: each run reserves room first, also for tickets Claude is still working on', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const settings = await useFakeAi(t, ROUTINE); // each run reports 20 tokens
  const s = site({ now: DAY });
  const runFor = (r) => triageIssue({ number: r.issue_number, token: 'actions-token', repo: s.gh.repo, settings, fetchImpl: s.gh.fetch, log: () => {}, budget: 45, reserve: () => 30, now: () => new Date(DAY) });
  const a = (await s.create('214', 'The cabinet door under my sink came off its hinge.')).body;
  const b = (await s.create('305', 'The hinge on my hallway closet door squeaks when I open it.')).body;
  // Both tickets wait for Claude at once: a run for A must leave room for B's, and 30 + 30 > 45.
  const first = await runFor(a);
  assert.equal(first.result, 'budget reached');
  assert.equal(first.used, 0);
  assert.equal(first.reserved, 60);
  // With A out of the queue, B fits (0 used + 30 reserved <= 45) and uses 20 tokens.
  assert.equal((await runFor(b)).result, 'triaged');
  // A third ticket would need 20 + 30 = 50 > 45, so it is stopped before Claude runs, not after.
  const c = (await s.create('412', 'The bathroom fan rattles when it runs.')).body;
  assert.equal((await runFor(c)).result, 'budget reached');
  assert.ok(issueOf(s.gh, c.id).labels.includes(LABELS.aiBudget));
  assert.ok(s.gh.comments.filter((x) => x.issue === c.issue_number).at(-1).body.includes('this run could need up to 30 more'));
});

test('a triage from any model other than Sonnet 5.5 is thrown away; Sonnet 5.5 is accepted and recorded', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  await t.test('Opus reported by Claude Code: not used', async (tt) => {
    const settings = await useFakeAi(tt, ROUTINE, { modelUsage: { 'claude-opus-5-5': { inputTokens: 10, outputTokens: 10 } } });
    const { gh, r, run } = await fileTicket('The cabinet door under my sink came off its hinge.');
    const out = await run(settings, { budget: 400000, allowedModels: ALLOWED_MODELS, now: () => new Date(DAY) });
    assert.equal(out.result, 'ai failed');
    assert.match(out.error, /claude-opus-5-5 instead of claude-sonnet-5-5/);
    const issue = issueOf(gh, r.id);
    assert.ok(issue.labels.includes(LABELS.aiFailed));
    const after = requestFromIssue(issue);
    assert.equal(after.llm.provider, 'rules', 'the instant code triage stays');
    assert.deepEqual(after.ai_usage, { '2026-12': 20 }, 'the tokens it spent still count against the budget');
  });
  await t.test('Sonnet 5.5 reported: used', async (tt) => {
    const settings = await useFakeAi(tt, ROUTINE, { modelUsage: { 'claude-sonnet-5-5': { inputTokens: 10, outputTokens: 10 } } });
    const { gh, r, run } = await fileTicket('The cabinet door under my sink came off its hinge.');
    assert.equal((await run(settings, { budget: 400000, allowedModels: ALLOWED_MODELS, now: () => new Date(DAY) })).result, 'triaged');
    assert.deepEqual(requestFromIssue(issueOf(gh, r.id)).llm.models_used, ['claude-sonnet-5-5']);
  });
});

test('a long conversation still fits in one issue', () => {
  const long = 'x'.repeat(4000);
  const r = { id: 'GH-1', unit: '214', text: long, status: 'needs_info', rev: 3, conversation: Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'agent' : 'tenant', text: long, at: DAY })) };
  const f = issueFields(r);
  assert.ok(f.body.length < 65536, `body is ${f.body.length} characters`);
  const back = requestFromIssue({ number: 1, body: f.body, labels: [], state: 'open' });
  assert.equal(back.conversation[0].text, long, 'the first message is kept');
  assert.equal(back.conversation.at(-1).text, long);
});

// ---- the Vercel adapter (repo root api/tickets.js), over real HTTP ----

test('the Vercel function answers over HTTP and talks to GitHub through the configured API', { skip: !existsSync(path.join(ROOT, '..', 'api', 'tickets.js')) }, async (t) => {
  const gh = fakeGitHub();
  const fakeApi = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const out = await gh.fetch(`http://fake${req.url}`, { method: req.method, headers: { Authorization: req.headers.authorization }, body: chunks.length ? Buffer.concat(chunks).toString() : undefined });
    res.writeHead(out.status, { 'Content-Type': 'application/json' });
    res.end(await out.text());
  });
  await new Promise((r) => fakeApi.listen(0, '127.0.0.1', r));
  const keys = ['FIXFLOW_GITHUB_TOKEN', 'FIXFLOW_REPO', 'MANAGER_PASSCODE', 'FIXFLOW_GITHUB_API_URL'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  Object.assign(process.env, { FIXFLOW_GITHUB_TOKEN: 'test-token', FIXFLOW_REPO: gh.repo, MANAGER_PASSCODE: PASS, FIXFLOW_GITHUB_API_URL: `http://127.0.0.1:${fakeApi.address().port}` });
  const { default: handler } = await import(pathToFileURL(path.join(ROOT, '..', 'api', 'tickets.js')).href);
  const fn = http.createServer(handler);
  await new Promise((r) => fn.listen(0, '127.0.0.1', r));
  t.after(() => {
    for (const k of keys) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    fn.close(); fakeApi.close();
  });
  const base = `http://127.0.0.1:${fn.address().port}/api/tickets`;
  const status = await fetch(`${base}?op=status`);
  assert.equal(status.headers.get('cache-control'), 'no-store');
  assert.equal((await status.json()).live, true);
  const created = await fetch(`${base}?op=create`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ unit: '304', text: 'The kitchen faucet drips all night.' }) });
  assert.equal(created.status, 200);
  assert.equal((await created.json()).id, 'GH-1');
  assert.equal(gh.issues.size, 1);
  const list = await fetch(`${base}?op=list`, { headers: { 'x-fixflow-manager': PASS } });
  assert.equal((await list.json()).length, 1);
  assert.equal((await fetch(`${base}?op=list`)).status, 401);
});

// ---- the online demo page with live tickets on (built page, browser stood in by a sandbox) ----

test('the online demo sends tenant requests to live tickets and shows them to the signed-in manager', async (t) => {
  const { execFile } = await import('node:child_process');
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const os = await import('node:os');
  const vm = await import('node:vm');
  const { promisify } = await import('node:util');
  const out = await mkdtemp(path.join(os.tmpdir(), 'fixflow-web-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, ['web/build.mjs', out], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  const html = await readFile(path.join(out, 'index.html'), 'utf8');
  const data = await readFile(path.join(out, 'data.json'), 'utf8');

  const { gh, call } = site({ now: DAY });
  const env = { FIXFLOW_GITHUB_TOKEN: 'test-token', FIXFLOW_REPO: gh.repo, MANAGER_PASSCODE: PASS };
  const prompts = [];
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const window = {
    prompt: (q) => { prompts.push(q); return PASS; },
    fetch: async (url, init = {}) => {
      if (url === 'data.json') return new Response(data);
      const u = new URL(url, 'https://demo.test/');
      if (u.pathname !== '/api/tickets') throw new Error(`unexpected request: ${url}`);
      const res = await handleTickets(
        { method: init.method || 'GET', query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body) : {}, headers: Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), ip: '10.9.9.9' },
        { env, fetchImpl: gh.fetch, now: () => DAY },
      );
      return new Response(JSON.stringify(res.body), { status: res.status, headers: { 'Content-Type': 'application/json' } });
    },
  };
  const sandbox = { window, location: { href: 'https://demo.test/', reload() {} }, console, setTimeout, clearTimeout, Response, URL, URLSearchParams, Blob, atob, crypto, TextEncoder, structuredClone, localStorage: mem(), sessionStorage: mem() };
  vm.createContext(sandbox);
  vm.runInContext(/<script>([\s\S]*?)<\/script>/.exec(html)[1], sandbox);
  const api = async (route, body) => {
    const res = await window.fetch(route, body ? { method: 'POST', body: JSON.stringify(body) } : {});
    return { status: res.status, body: JSON.parse(JSON.stringify(await res.json())) };
  };

  const settings = await api('/api/settings');
  assert.equal(settings.body.live, true);
  assert.equal(settings.body.live_manager, false);

  const created = await api('/api/requests', { unit: '214', tenant_name: 'Test Tenant', text: 'The cabinet door under my sink came off its hinge.', photos: ['data:image/png;base64,AAAA'] });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.id, 'GH-1');
  assert.equal(gh.issues.size, 1, 'the request became a GitHub issue');
  assert.deepEqual(created.body.photos, [], 'photos are not uploaded to live tickets');

  const mine = await api('/api/units/214');
  assert.ok(mine.body.open_requests.some((r) => r.id === 'GH-1'), 'the tenant sees it under My requests');
  assert.equal((await api('/api/requests/GH-1')).body.id, 'GH-1');
  const reply = await api('/api/requests/GH-1/reply', { text: 'It is the left door.' });
  assert.equal(reply.status, 200);

  const before = (await api('/api/requests')).body;
  assert.ok(!before.some((r) => r.id === 'GH-1'), 'live tickets stay hidden until the manager signs in');
  assert.ok(before.length >= 120, 'the recorded week is still there');

  const approved = await api('/api/requests/GH-1/decision', { action: 'approve' });
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(prompts.length, 1, 'the manager was asked for the passcode once');
  assert.equal((await api('/api/settings')).body.live_manager, true);
  const after = (await api('/api/requests')).body;
  assert.equal(after.find((r) => r.id === 'GH-1').status, 'approved');
  assert.equal((await api('/api/requests/GH-1/complete', {})).body.status, 'completed');
  assert.equal(issueOf(gh, 'GH-1').state, 'closed');
  assert.equal(prompts.length, 1);
  assert.equal((await call('GET', { op: 'list' }, {}, { manager: true })).body[0].status, 'completed');

  // Issue #24: the manager reopens it from the demo page (live ticket), and a recorded-week request too.
  const reopened = await api('/api/requests/GH-1/reopen', { note: 'Tenant called: the door fell off again.' });
  assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
  assert.equal(reopened.body.status, 'escalated');
  assert.equal(issueOf(gh, 'GH-1').state, 'open');
  const local = before.find((r) => r.status === 'awaiting_approval' && r.work_order);
  assert.equal((await api(`/api/requests/${local.id}/reopen`, { note: 'x' })).status, 409, 'not decided yet');
  assert.equal((await api(`/api/requests/${local.id}/decision`, { action: 'approve' })).status, 200);
  const localRe = await api(`/api/requests/${local.id}/reopen`, { note: 'Tenant called back.' });
  assert.equal(localRe.status, 200, JSON.stringify(localRe.body));
  assert.equal(localRe.body.status, 'escalated');
  assert.equal(localRe.body.reopened.by, 'manager');
});
