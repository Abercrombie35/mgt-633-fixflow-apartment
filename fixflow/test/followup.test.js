// Follow-up messages on existing requests (src/followup.js). Uses the no-AI rules provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage, completeRequest, markRead, SAFETY_LINE, applyDecision } from '../src/followup.js';

const settings = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const NOW = '2026-12-11T17:00:00-05:00';
async function approved(text = 'The cabinet door under my sink came off its hinge.') {
  const r = { id: 'R-9001', unit: '122', tenant_name: 'Priya Nair', submitted_at: '2026-12-10T10:00:00-05:00', channel: 'portal', text, photos: [], conversation: [{ role: 'tenant', text, at: '2026-12-10T10:00:00-05:00' }] };
  await triageRequest(r, settings, {});
  assert.ok(r.work_order, 'routine request gets a draft work order');
  r.status = 'approved'; r.work_order.status = 'approved';
  r.decision = { action: 'approve', note: '', at: NOW, by: 'manager' };
  return r;
}

test('a plain follow-up after approval is recorded for the manager and leaves the work order alone', async () => {
  const r = await approved();
  const before = JSON.stringify(r.work_order);
  const out = await handleTenantMessage(r, 'Can the technician come after 3pm?', { settings, now: NOW });
  assert.equal(out.action, 'recorded');
  assert.equal(r.status, 'approved');
  assert.equal(JSON.stringify(r.work_order), before);
  assert.equal(r.new_tenant_message_after_decision, true);
  assert.equal(r.conversation.at(-1).role, 'agent');
  markRead(r);
  assert.equal(r.new_tenant_message_after_decision, false);
});

test('new safety information after approval reopens the request and escalates it', async () => {
  const r = await approved();
  const out = await handleTenantMessage(r, 'Now there is a strong gas smell in the kitchen too.', { settings, now: NOW });
  assert.equal(out.action, 'reopened');
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
  assert.equal(r.decision, undefined);
  assert.equal(r.decision_history.length, 1);
  assert.match(r.checks.escalation_reasons[0], /^Reopened/);
});

test('a negated hazard word does not reopen ("no gas smell")', async () => {
  const r = await approved();
  const out = await handleTenantMessage(r, 'Just checking in. No gas smell or anything, all fine.', { settings, now: NOW });
  assert.equal(out.action, 'recorded');
  assert.equal(r.status, 'approved');
});

test('only approved jobs can be marked done; a hazard after completion reopens', async () => {
  const r = await approved();
  assert.equal(completeRequest({ status: 'awaiting_approval' }, { now: NOW }) !== null, true);
  assert.equal(completeRequest(r, { now: NOW }), null);
  assert.equal(r.status, 'completed');
  const out = await handleTenantMessage(r, 'The pipe burst under the sink and water is pouring out.', { settings, now: NOW });
  assert.equal(out.action, 'reopened');
  assert.equal(r.status, 'escalated');
  assert.equal(r.reopened.from_status, 'completed');
});

// Issue #23: these were recorded as routine ("Your repair is still booked") before the fix.
const MISSED_BEFORE = [
  "There's a hissing sound behind the oven and I keep getting a headache.",
  'Water is dripping into the breaker box in the hallway closet.',
  'The oven is smoking badly and the kitchen is filling up.',
  "The heater smells like it's burning and there's a haze in the room.",
  "My son is inside the elevator and the doors won't open.",
];
for (const text of MISSED_BEFORE) {
  test(`a hazard after approval reopens the request (issue #23): "${text}"`, async () => {
    const r = await approved();
    const out = await handleTenantMessage(r, text, { settings, now: NOW });
    assert.equal(out.action, 'reopened');
    assert.equal(r.status, 'escalated');
    assert.equal(r.triage.priority, 'P1');
    assert.ok(!/still booked/.test(r.conversation.at(-1).text), 'the tenant is not told the repair is still booked');
  });
}

test('a message the net does not flag still tells the tenant who to call (issue #23)', async () => {
  for (const status of ['approved', 'completed', 'rejected']) {
    const r = await approved();
    if (status === 'completed') completeRequest(r, { now: NOW });
    if (status === 'rejected') { r.status = 'rejected'; r.decision = { action: 'reject', note: 'dup', at: NOW, by: 'manager' }; }
    const out = await handleTenantMessage(r, 'Can the technician come after 3pm?', { settings, now: NOW });
    assert.equal(out.action, 'recorded');
    const reply = r.conversation.at(-1).text;
    assert.ok(reply.endsWith(SAFETY_LINE), `${status}: reply ends with the safety line`);
    assert.match(reply, /911/);
    assert.match(reply, /860-555-0199/);
    assert.doesNotMatch(reply, /reopen/, `${status}: the reply does not promise a reopen the manager cannot do (#24)`);
  }
});

// Issue #27: approving an emergency at a lower priority needs a note, like rejecting one.
async function drafted(text) {
  const r = { id: 'R-9101', unit: '122', tenant_name: 'Priya Nair', submitted_at: NOW, channel: 'portal', text, photos: [], conversation: [{ role: 'tenant', text, at: NOW }] };
  await triageRequest(r, settings, {});
  assert.ok(r.work_order, 'the request has a draft work order');
  return r;
}
const GAS = 'Strong gas smell by the stove in the kitchen.';
const ROUTINE_TEXT = 'The cabinet door under my sink came off its hinge.';

test('lowering an emergency when approving needs a note (issue #27)', async () => {
  const r = await drafted(GAS);
  assert.equal(r.triage.priority, 'P1');
  const err = applyDecision(r, { action: 'approve', work_order: { priority: 'P3' } }, NOW);
  assert.equal(err.code, 400);
  assert.match(err.error, /P1 to P3 needs a note/);
  assert.equal(r.decision, undefined, 'nothing was decided');
  assert.equal(r.work_order.priority, 'P1', 'the draft is unchanged');
  assert.equal(applyDecision(r, { action: 'approve', work_order: { priority: 'P3' }, note: '   ' }, NOW).code, 400, 'a blank note does not count');
});

test('with a note the emergency can be lowered, and the change is recorded (issue #27)', async () => {
  const r = await drafted(GAS);
  assert.equal(applyDecision(r, { action: 'approve', work_order: { priority: 'P3' }, note: 'Gas company checked it: no leak, burner valve only.' }, NOW), null);
  assert.equal(r.status, 'approved');
  assert.equal(r.work_order.priority, 'P3');
  assert.equal(r.triage.priority, 'P1', 'the triage keeps what the system decided');
  assert.deepEqual(r.decision.priority_change, { from: 'P1', to: 'P3' });
  assert.equal(r.conversation.at(-1).role, 'manager');
});

test('no note is needed when the priority is unchanged, raised, or a non-emergency is lowered (issue #27)', async () => {
  const same = await drafted(GAS);
  assert.equal(applyDecision(same, { action: 'approve', work_order: { priority: 'P1' } }, NOW), null, 'the page always sends the priority; unchanged is fine');
  assert.equal(same.decision.priority_change, undefined);

  const raised = await drafted(ROUTINE_TEXT);
  const was = raised.triage.priority;
  assert.equal(applyDecision(raised, { action: 'approve', work_order: { priority: 'P1' } }, NOW), null);
  assert.deepEqual(raised.decision.priority_change, { from: was, to: 'P1' });

  const routine = await drafted(ROUTINE_TEXT);
  assert.notEqual(routine.triage.priority, 'P1');
  assert.equal(applyDecision(routine, { action: 'approve', work_order: { priority: 'P4' } }, NOW), null);
});

test('a P1 draft is protected even if the triage says otherwise (issue #27)', async () => {
  const r = await drafted(ROUTINE_TEXT);
  r.work_order = { ...r.work_order, priority: 'P1' }; // e.g. an earlier edit raised the draft
  assert.equal(applyDecision(r, { action: 'approve', work_order: { priority: 'P4' } }, NOW).code, 400);
});
