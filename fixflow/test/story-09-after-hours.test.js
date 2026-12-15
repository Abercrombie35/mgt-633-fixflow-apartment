// Story 9 [5 SP]: After-hours emergencies: tell the tenant right away who to call.
// Uses the no-AI rules provider. Office hours are Mon–Fri 8 am–6 pm (src/afterhours.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage } from '../src/followup.js';
import { isAfterHours, OFFICE } from '../src/afterhours.js';
import { loadData, localParts } from '../src/data.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const THU_2AM = '2026-12-10T02:05:00-05:00';
const TUE_10AM = '2026-12-08T10:00:00-05:00';
const request = (unit, text, at) => ({ id: 'R-4001', unit, tenant_name: 'T', submitted_at: at, last_activity: at, channel: 'portal', text, conversation: [{ role: 'tenant', text, at }] });

test('office hours are Monday to Friday, 8 am to 6 pm', () => {
  assert.equal(isAfterHours('2026-12-11T17:59:00-05:00'), false); // Fri 5:59 pm
  assert.equal(isAfterHours('2026-12-11T18:00:00-05:00'), true); // Fri 6 pm
  assert.equal(isAfterHours('2026-12-14T07:59:00-05:00'), true); // Mon 7:59 am
  assert.equal(isAfterHours('2026-12-14T08:00:00-05:00'), false); // Mon 8 am
  assert.equal(isAfterHours('2026-12-12T12:00:00-05:00'), true); // Saturday noon
});

test('a gas smell at 2 am: the first reply has the safety steps, who is being phoned, and the 24-hour number', async () => {
  const r = request('611', 'Strong gas smell by the stove.', THU_2AM);
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
  const reply = r.triage.tenant_reply;
  assert.match(reply, /^If you smell gas/, 'safety steps come first');
  assert.ok(reply.includes(r.technician.name), 'the tenant is told who is coming');
  assert.ok(reply.includes(OFFICE.emergency_line), 'the tenant gets the 24-hour number');
  assert.ok(reply.includes(`${OFFICE.callback_minutes} minutes`));
  assert.match(reply, /Do not wait for us to call 911 or the gas company/);
  assert.equal(r.conversation.at(-1).text.split('\n')[0], reply.split('\n')[0], 'the reply goes out with the request, not later');
});

test('the on-call technician and the manager are phoned at once', async () => {
  const r = request('611', 'Strong gas smell by the stove.', THU_2AM);
  await triageRequest(r, S);
  const [tech, manager] = r.after_hours.notify;
  assert.equal(tech.who, 'On-call technician');
  assert.equal(tech.name, r.technician.name);
  assert.ok(loadData().techIndex[r.technician.id].on_call.includes(localParts(THU_2AM).day), 'the technician phoned is on call that night');
  assert.equal(manager.who, 'Property manager');
  assert.equal(manager.phone, OFFICE.manager_phone);
  for (const n of r.after_hours.notify) assert.match(n.how, /now/);
});

test('someone trapped in the elevator at 3 am Saturday: the elevator company is phoned', async () => {
  const r = request('314', 'The elevator is stuck between floors and my neighbor is trapped inside.', '2026-12-12T03:00:00-05:00');
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.after_hours.notify[0].who, 'Vendor emergency line');
  assert.equal(r.after_hours.notify[1].who, 'Property manager');
  assert.ok(r.triage.tenant_reply.includes(OFFICE.emergency_line));
  assert.match(r.triage.tenant_reply, /call 911/);
});

test('nothing waits for the morning: a hazard reported later that night alerts people at that moment', async () => {
  const r = request('122', 'The cabinet door under my sink came off its hinge.', '2026-12-09T11:00:00-05:00');
  await triageRequest(r, S);
  r.status = 'approved'; r.work_order.status = 'approved'; r.decision = { action: 'approve', at: '2026-12-09T12:00:00-05:00', by: 'manager' };
  await handleTenantMessage(r, 'Now there is a strong gas smell in the kitchen.', { settings: S, now: '2026-12-10T02:30:00-05:00' });
  assert.equal(r.status, 'escalated');
  assert.ok(r.after_hours, 'after-hours calls are made for the 2:30 am message');
  assert.ok(r.triage.tenant_reply.includes(OFFICE.emergency_line));
});

test('the same emergency in office hours is escalated without after-hours calls', async () => {
  const r = request('611', 'Strong gas smell by the stove.', TUE_10AM);
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.after_hours, null);
  assert.ok(!r.triage.tenant_reply.includes(OFFICE.emergency_line));
});

test('a routine request at night wakes nobody', async () => {
  const r = request('122', 'The cabinet door under my sink came off its hinge.', THU_2AM);
  await triageRequest(r, S);
  assert.equal(r.status, 'awaiting_approval');
  assert.equal(r.after_hours, null);
});
