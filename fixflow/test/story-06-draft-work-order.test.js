// Story 6 [3 SP]: Draft a work order for the manager's approval. Nothing is dispatched until she approves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { addHours, loadData } from '../src/data.js';
import { startServer } from './helpers/server.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const NOW = '2026-12-11T17:00:00-05:00';
const TEXT = 'The cabinet door under my sink came off its hinge.';
const request = (unit, text) => ({ id: 'R-2001', unit, tenant_name: 'T', submitted_at: NOW, channel: 'portal', text, conversation: [{ role: 'tenant', text, at: NOW }] });

test('a routine request gets a complete draft work order', async () => {
  const r = request('122', TEXT);
  await triageRequest(r, S);
  const wo = r.work_order;
  assert.equal(r.status, 'awaiting_approval');
  assert.equal(wo.status, 'draft');
  assert.equal(wo.number, 'WO-26-2001');
  assert.match(wo.title, /Unit 122/);
  assert.ok(wo.description.includes(TEXT), 'the tenant\'s words are in the work order');
  assert.equal(wo.category, r.triage.category);
  assert.equal(wo.issue_tag, r.triage.issue_tag);
  assert.equal(wo.priority, r.triage.priority);
  assert.equal(wo.due_by, addHours(NOW, loadData().priorityIndex[wo.priority].correct_within_hours));
  assert.equal(wo.technician_id, r.technician.id);
  assert.ok(wo.access_notes.length > 0);
});

test('no work order while the tenant still has questions to answer', async () => {
  const r = request('214', 'There is water on the floor.');
  await triageRequest(r, S);
  assert.equal(r.status, 'needs_info');
  assert.equal(r.work_order, null);
});

test('an emergency still comes with a ready draft and a technician for the manager', async () => {
  const r = request('611', 'Strong gas smell by the stove.');
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.work_order?.status, 'draft');
  assert.ok(r.work_order.technician_id);
});

test('nothing is dispatched until the manager approves; she can edit, approve once, then mark it done', async (t) => {
  const app = await startServer(t);
  const r = (await app.post('/api/requests', { unit: '122', tenant_name: 'Jane Doe', text: TEXT })).body;
  assert.equal(r.work_order.status, 'draft');
  const techId = r.work_order.technician_id;
  const jobs = async () => (await app.get('/api/technicians')).body.find((x) => x.id === techId).open_jobs;
  const before = await jobs();

  // Marking done before approval is refused.
  assert.equal((await app.post(`/api/requests/${r.id}/complete`, {})).status, 409);
  // Reassigning to a technician without the skill is refused.
  const pestVendor = loadData().technicians.find((x) => (x.primary_skills || []).includes('pest'));
  const wrong = await app.post(`/api/requests/${r.id}/decision`, { action: 'approve', technician_id: pestVendor.id });
  assert.equal(wrong.status, 400);
  assert.equal(await jobs(), before, 'no technician is booked before approval');

  const ok = await app.post(`/api/requests/${r.id}/decision`, { action: 'approve', work_order: { access_notes: 'Tenant works nights; call after 2pm.' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, 'approved');
  assert.equal(ok.body.work_order.status, 'approved');
  assert.equal(ok.body.work_order.access_notes, 'Tenant works nights; call after 2pm.');
  assert.equal(ok.body.decision.by, 'manager');
  assert.equal(await jobs(), before + 1, 'the job counts for the technician only after approval');
  assert.equal((await app.post(`/api/requests/${r.id}/decision`, { action: 'approve' })).status, 409, 'cannot approve twice');

  const done = await app.post(`/api/requests/${r.id}/complete`, { note: 'Hinge replaced.' });
  assert.equal(done.status, 200);
  assert.equal(done.body.status, 'completed');
  assert.equal(done.body.work_order.status, 'completed');
});

test('rejecting an emergency needs a note explaining why', async (t) => {
  const app = await startServer(t);
  const r = (await app.post('/api/requests', { unit: '611', tenant_name: 'Jane Doe', text: 'Strong gas smell by the stove.' })).body;
  assert.equal(r.triage.priority, 'P1');
  assert.equal((await app.post(`/api/requests/${r.id}/decision`, { action: 'reject' })).status, 400);
  assert.equal((await app.post(`/api/requests/${r.id}/decision`, { action: 'reject', note: 'Gas company already on site.' })).status, 200);
});

test('lowering an emergency when approving needs a note, over the API (issue #27)', async (t) => {
  const app = await startServer(t);
  const r = (await app.post('/api/requests', { unit: '611', tenant_name: 'Jane Doe', text: 'Strong gas smell by the stove.' })).body;
  assert.equal(r.triage.priority, 'P1');
  const silent = await app.post(`/api/requests/${r.id}/decision`, { action: 'approve', work_order: { priority: 'P4' } });
  assert.equal(silent.status, 400);
  const ok = await app.post(`/api/requests/${r.id}/decision`, { action: 'approve', work_order: { priority: 'P3' }, note: 'Gas company checked: burner valve only.' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.decision.priority_change, { from: 'P1', to: 'P3' });
  assert.equal(ok.body.triage.priority, 'P1');
});

test('API: the manager reopens an approved job with a note; the technician booking is released until a new approval (issue #24)', async (t) => {
  const app = await startServer(t);
  const r = (await app.post('/api/requests', { unit: '122', tenant_name: 'Jane Doe', text: TEXT })).body;
  const techId = r.work_order.technician_id;
  const jobs = async () => (await app.get('/api/technicians')).body.find((x) => x.id === techId).open_jobs;
  const before = await jobs();
  assert.equal((await app.post(`/api/requests/${r.id}/reopen`, { note: 'x' })).status, 409, 'not decided yet: already open');
  await app.post(`/api/requests/${r.id}/decision`, { action: 'approve' });
  assert.equal(await jobs(), before + 1);
  assert.equal((await app.post(`/api/requests/${r.id}/reopen`, {})).status, 400, 'a note is required');
  const re = await app.post(`/api/requests/${r.id}/reopen`, { note: 'Tenant called: water near the outlet now.' });
  assert.equal(re.status, 200);
  assert.equal(re.body.status, 'escalated');
  assert.equal(re.body.work_order.status, 'draft');
  assert.equal(re.body.work_order.number, r.work_order.number, 'same work order number');
  assert.equal(await jobs(), before, 'nothing stays dispatched without a new approval');
  assert.equal((await app.post(`/api/requests/${r.id}/decision`, { action: 'approve' })).status, 200, 'the manager decides again');
});
