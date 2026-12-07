// Follow-up messages on existing requests (src/followup.js). Uses the no-AI rules provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage, completeRequest, markRead } from '../src/followup.js';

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
