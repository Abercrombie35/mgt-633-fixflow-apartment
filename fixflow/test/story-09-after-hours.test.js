// Story 9 [5 SP]: After-hours emergencies: tell the tenant right away who to call.
// Uses the no-AI rules provider. Office hours are Mon–Fri 8 am–6 pm (src/afterhours.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage } from '../src/followup.js';
import { afterHoursPlan, isAfterHours, OFFICE } from '../src/afterhours.js';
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

// Nobody qualified on call. Priya Natarajan is the only licensed electrician (on call Tuesdays) and
// Marcus Reyes the only gas technician (on call Mondays and Thursdays), per data/technicians.json.
const SPARKS = 'The outlet sparked when I plugged in the toaster.';
const SUN_11PM = '2026-12-13T23:00:00-05:00';
const TUE_11PM = '2026-12-08T23:00:00-05:00';
const SAT_2AM = '2026-12-12T02:00:00-05:00';

function assertNoTechnicianPromised(r) {
  assert.ok(r.technician.coverage_gap, 'code sees that nobody qualified can come in time');
  assert.ok(r.checks.escalation_reasons.some((x) => x.startsWith('Coverage gap')), 'the manager is told about the gap');
  const reply = r.triage.tenant_reply;
  assert.ok(!reply.includes(r.technician.name), `the off-duty technician (${r.technician.name}) must not be named to the tenant`);
  assert.doesNotMatch(reply, /on-call technician/);
  assert.match(reply, /no technician who can handle this is on call right now/);
  assert.match(reply, /building manager, who will send an emergency contractor/);
  assert.ok(reply.includes(OFFICE.emergency_line), 'the tenant still gets the 24-hour number');
  assert.equal(r.after_hours.technician_phoned, false);
  assert.deepEqual(r.after_hours.notify.map((n) => n.who), ['Property manager'], 'nobody off duty is phoned; the manager is');
  assert.match(r.after_hours.notify[0].how, /now/);
  assert.match(r.after_hours.notify[0].how, /emergency contractor/);
  assert.ok(!r.after_hours.summary.includes(r.technician.name));
}

test('sparks at 11 pm Sunday, no electrician on call: the tenant is not told an off-duty technician is coming', async () => {
  const r = request('214', SPARKS, SUN_11PM);
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
  assert.ok(!loadData().techIndex[r.technician.id].on_call.includes(localParts(SUN_11PM).day));
  assertNoTechnicianPromised(r);
});

test('the same sparks at 11 pm Tuesday, when the electrician is on call: she is named and phoned', async () => {
  const r = request('214', SPARKS, TUE_11PM);
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.ok(!r.technician.coverage_gap);
  assert.ok(loadData().techIndex[r.technician.id].on_call.includes(localParts(TUE_11PM).day));
  assert.equal(r.after_hours.technician_phoned, true);
  assert.equal(r.after_hours.notify[0].who, 'On-call technician');
  assert.equal(r.after_hours.notify[0].name, r.technician.name);
  assert.ok(r.triage.tenant_reply.includes(`our on-call technician, ${r.technician.name},`));
});

test('gas at 2 am Saturday, no gas technician on call: no name, the manager sends a contractor, the 911 warning stays', async () => {
  const r = request('611', 'Strong gas smell by the stove.', SAT_2AM);
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.category, 'gas');
  assert.match(r.triage.tenant_reply, /^If you smell gas/, 'safety steps still come first');
  assert.match(r.triage.tenant_reply, /Do not wait for us to call 911 or the gas company/);
  assert.match(r.technician.coverage_gap, /gas utility/);
  assertNoTechnicianPromised(r);
});

test('a hazard written at 2:30 am on a daytime request is matched to who can come at 2:30 am', async () => {
  const r = request('214', 'My bedroom ceiling light flickers sometimes.', TUE_10AM);
  await triageRequest(r, S);
  assert.equal(r.status, 'awaiting_approval');
  assert.equal(r.triage.category, 'electrical');
  r.status = 'approved'; r.work_order.status = 'approved'; r.decision = { action: 'approve', at: '2026-12-08T11:00:00-05:00', by: 'manager' };
  const now = '2026-12-09T02:30:00-05:00'; // Wednesday: the electrician was on shift Tuesday 10 am but is not on call tonight
  await handleTenantMessage(r, 'Now the outlet next to it sparked.', { settings: S, now });
  assert.equal(r.status, 'escalated');
  assert.ok(Date.parse(r.technician.available_at) >= Date.parse(now), 'availability counts from the 2:30 am message');
  assertNoTechnicianPromised(r);
});

test('a hazard written at 11 pm Tuesday on Monday\'s request: the electrician on call that night is named', async () => {
  const r = request('214', 'My bedroom ceiling light flickers sometimes.', '2026-12-07T10:00:00-05:00');
  await triageRequest(r, S);
  r.status = 'approved'; r.work_order.status = 'approved'; r.decision = { action: 'approve', at: '2026-12-07T11:00:00-05:00', by: 'manager' };
  await handleTenantMessage(r, 'Now the outlet next to it sparked.', { settings: S, now: TUE_11PM });
  assert.equal(r.status, 'escalated');
  assert.ok(!r.technician.coverage_gap, 'the wait counts from 11 pm Tuesday, not from Monday morning');
  assert.equal(r.after_hours.notify[0].who, 'On-call technician');
  assert.ok(r.triage.tenant_reply.includes(`our on-call technician, ${r.technician.name},`));
});

test('sparks at 6:30 am Monday: the electrician who starts at 8 is phoned, and not called on call', async () => {
  const r = request('214', SPARKS, '2026-12-14T06:30:00-05:00');
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.ok(!r.technician.coverage_gap, 'she can come inside the 2-hour window');
  assert.equal(r.after_hours.notify[0].who, 'Technician starting at 8:00 am');
  assert.ok(r.triage.tenant_reply.includes(`our technician ${r.technician.name}, who starts at 8:00 am,`));
  assert.doesNotMatch(r.triage.tenant_reply, /on-call technician/);
});

test('the tenant is told who is coming only in words that match when they can come', () => {
  const at = '2026-12-14T06:30:00-05:00'; // Monday 6:30 am, before the office opens
  const triage = { category: 'electrical', priority: 'P1' };
  const tech = { id: 'T9', name: 'Test Tech', type: 'staff', phone: '860-555-0000', available_at: at };
  const plan = (t) => afterHoursPlan({ at, technician: t, triage, emergency: true });

  const onCall = plan({ ...tech, available_how: 'on call today' });
  assert.equal(onCall.notify[0].who, 'On-call technician');
  assert.match(onCall.tenant_line, /our on-call technician, Test Tech,/);

  const onShift = plan({ ...tech, available_how: 'on shift now' });
  assert.equal(onShift.notify[0].who, 'Technician on shift');
  assert.match(onShift.tenant_line, /our technician on duty, Test Tech,/);
  assert.doesNotMatch(onShift.tenant_line, /on-call/);

  const later = plan({ ...tech, available_at: '2026-12-14T08:00:00-05:00', available_how: 'shift starts later today' });
  assert.equal(later.notify[0].who, 'Technician starting at 8:00 am');
  assert.match(later.tenant_line, /our technician Test Tech, who starts at 8:00 am,/);
  assert.doesNotMatch(later.tenant_line, /on-call/);

  const gap = plan({ ...tech, available_at: '2026-12-14T16:00:00-05:00', available_how: 'next shift mon', coverage_gap: 'No qualified on-call technician within 2 h' });
  assert.equal(gap.technician_phoned, false);
  assert.ok(!gap.tenant_line.includes('Test Tech'));
  assert.deepEqual(gap.notify.map((n) => n.who), ['Property manager']);

  assert.equal(afterHoursPlan({ at: TUE_10AM, technician: tech, triage }), null, 'nothing extra in office hours');
});
