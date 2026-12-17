// Story 1 [3 SP]: Tenant submits a maintenance request with photos.
// Runs against a private copy of the real server (rules provider, no AI needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers/server.js';

// 1x1 PNG
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const TEXT = 'The cabinet door under my sink came off its hinge.';

test('a tenant reports a problem with photos, it is triaged straight away, and they can follow it', async (t) => {
  const app = await startServer(t);
  const res = await app.post('/api/requests', { unit: '122', tenant_name: 'Jane Doe', text: TEXT, photos: [PHOTO, PHOTO, PHOTO, PHOTO] });
  assert.equal(res.status, 200);
  const r = res.body;

  // What the tenant entered is kept.
  assert.equal(r.unit, '122');
  assert.equal(r.tenant_name, 'Jane Doe');
  assert.equal(r.text, TEXT);

  // Up to 3 photos: a fourth is dropped, and the saved photos can be opened.
  assert.equal(r.photos.length, 3);
  for (const url of r.photos) {
    const img = await app.get(url);
    assert.equal(img.status, 200, url);
    assert.match(img.type, /^image\/png/);
  }

  // Triage ran automatically: no manager action was needed.
  assert.notEqual(r.status, 'new');
  assert.ok(['awaiting_approval', 'needs_info', 'escalated'].includes(r.status), r.status);
  assert.ok(r.triage?.category && r.triage?.priority);

  // The tenant gets a reply (their confirmation) right after their own message.
  assert.equal(r.conversation[0].role, 'tenant');
  assert.equal(r.conversation[0].text, TEXT);
  assert.equal(r.conversation.at(-1).role, 'agent');
  assert.ok(r.conversation.at(-1).text.trim().length > 0);

  // They can follow it: the request can be looked up and is in the list.
  const again = await app.get(`/api/requests/${r.id}`);
  assert.equal(again.status, 200);
  assert.equal(again.body.id, r.id);
  assert.ok((await app.get('/api/requests')).body.some((x) => x.id === r.id));

  // And they can message on it.
  const reply = await app.post(`/api/requests/${r.id}/reply`, { text: 'Can the technician come after 3pm?' });
  assert.equal(reply.status, 200);
  assert.ok(reply.body.conversation.some((m) => m.role === 'tenant' && m.text === 'Can the technician come after 3pm?'));
});

test('the request form rejects an unknown unit or an empty description, and saves nothing', async (t) => {
  const app = await startServer(t);
  const unknownUnit = await app.post('/api/requests', { unit: '999', tenant_name: 'Jane Doe', text: TEXT });
  assert.equal(unknownUnit.status, 400);
  assert.match(unknownUnit.body.error, /unit/i);
  const empty = await app.post('/api/requests', { unit: '122', tenant_name: 'Jane Doe', text: '   ' });
  assert.equal(empty.status, 400);
  assert.deepEqual((await app.get('/api/requests')).body, []);
});
