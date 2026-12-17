// Regression for the chat loop found on Dec 7: the assistant re-asked the same questions,
// then kept saying "we need a little more detail" with no question at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage } from '../src/followup.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const now = '2026-12-11T17:00:00-05:00';
const agentMsgs = (r) => r.conversation.filter((m) => m.role === 'agent').map((m) => m.text);

test('never asks the same questions twice, and never says "need more detail" without asking anything', async () => {
  const r = { id: 'R-1', unit: '116', tenant_name: 'T', submitted_at: now, channel: 'portal', text: "there's a problem in my room", conversation: [{ role: 'tenant', text: "there's a problem in my room", at: now }] };
  await triageRequest(r, S);
  assert.equal(r.status, 'needs_info');
  for (const t of ['Right room, pretty bad state. Started this evening.', 'Please help fast', 'What details do you need?']) {
    await handleTenantMessage(r, t, { settings: S, now });
    assert.notEqual(r.status, 'needs_info', 'should stop asking after one answer with nothing new to ask');
  }
  const msgs = agentMsgs(r);
  const questionLines = msgs.flatMap((m) => m.split('\n').filter((l) => /^\d+\./.test(l)));
  assert.equal(new Set(questionLines).size, questionLines.length, 'a question was repeated');
  for (const m of msgs.slice(1)) assert.doesNotMatch(m, /need a little more detail/i);
  assert.ok(r.new_tenant_message_after_decision, 'manager should see the extra messages');
});

test('rain coming in is categorised as water intrusion, urgent', async () => {
  const text = 'Water is leaking in through my bedroom window every time it rains, and it is raining now.';
  const r = { id: 'R-2', unit: '116', tenant_name: 'T', submitted_at: now, channel: 'portal', text, conversation: [{ role: 'tenant', text, at: now }] };
  await triageRequest(r, S);
  assert.equal(r.triage.issue_tag, 'water_intrusion');
  assert.equal(r.triage.priority, 'P2');
});
