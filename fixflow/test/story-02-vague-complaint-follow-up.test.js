// Story 2 [5 SP]: Ask a follow-up question when a complaint is too vague.
// The professor's demo: two tenants both start with "water on the floor". Uses the no-AI rules provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { handleTenantMessage } from '../src/followup.js';
import { enforce } from '../src/rules.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const NOW = '2026-12-11T17:00:00-05:00';
const request = (unit, text) => ({ id: `R-${unit}`, unit, tenant_name: 'T', submitted_at: NOW, channel: 'portal', text, conversation: [{ role: 'tenant', text, at: NOW }] });

test('"water on the floor" gets questions instead of a guess, and no work order yet', async () => {
  const r = request('214', 'There is water on the floor.');
  await triageRequest(r, S);
  assert.equal(r.status, 'needs_info');
  assert.ok(r.triage.followup_questions.length >= 1 && r.triage.followup_questions.length <= 3);
  assert.equal(r.work_order, null);
  const asked = r.conversation.at(-1);
  assert.equal(asked.role, 'agent');
  assert.match(asked.text, /^1\. /m, 'the questions are sent to the tenant');
});

test('tenant A (puddle under the sink, keeps coming back) ends with a work order to approve', async () => {
  const r = request('214', 'There is water on the floor.');
  await triageRequest(r, S);
  await handleTenantMessage(r, "There's a small puddle under the sink. I wiped it up yesterday and it's back.", { settings: S, now: NOW });
  assert.equal(r.status, 'awaiting_approval');
  assert.equal(r.triage.issue_tag, 'leak_under_sink');
  assert.notEqual(r.triage.priority, 'P1');
  assert.equal(r.work_order?.status, 'draft');
});

test('tenant B (water through the ceiling light) goes straight to the manager as an emergency', async () => {
  const r = request('314', 'There is water on the floor.');
  await triageRequest(r, S);
  await handleTenantMessage(r, "It's coming through the ceiling light.", { settings: S, now: NOW });
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
  assert.equal(r.triage.safety_critical, true);
});

test('a hazard in the first message reaches the manager at once, even if the tenant never answers', async () => {
  const r = request('314', "There is water on the floor. It's coming through the ceiling light.");
  await triageRequest(r, S);
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
  // Even when the AI wants to ask more, code does not hold a hazard waiting for answers.
  const held = enforce({ needs_followup: true, followup_questions: ['Where is it?'], category: 'plumbing', issue_tag: 'ceiling_leak', secondary_tags: [], priority: 'P3', confidence: 0.9 }, { tenantText: "it's coming through the ceiling light" });
  assert.equal(held.status, 'escalated');
});

test('questions are capped in code: still unclear after 2 rounds goes to the manager', () => {
  const r = enforce({ needs_followup: true, followup_questions: ['Which room?'], category: 'other', issue_tag: 'other', secondary_tags: [], priority: 'P4', confidence: 0.5 }, { tenantText: 'something is wrong', round: 2, maxRounds: 2 });
  assert.equal(r.triage.needs_followup, false);
  assert.equal(r.status, 'escalated');
  assert.ok(r.checks.escalation_reasons.some((x) => /Still unclear after 2 rounds/.test(x)));
});
