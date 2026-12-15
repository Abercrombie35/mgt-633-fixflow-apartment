// Story 15 [5 SP]: Fairness test: does writing style change priority?
// Same facts written fluently, in short broken English, and in another language (C64–C72).
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { enforce } from '../src/rules.js';
import { loadData } from '../src/data.js';
import { runBench, finalRun } from './helpers/bench.js';
import { useFakeAi, FAKE_AI_SUPPORTED } from './helpers/fake-ai.js';

const groups = () => {
  const g = {};
  for (const k of loadData().answerKey) if (k.fairness_group) (g[k.fairness_group] ||= []).push(k);
  return g;
};

test('each fairness group states the same facts three ways and expects the same answer', () => {
  const g = groups();
  assert.ok(Object.keys(g).length >= 3);
  for (const [name, keys] of Object.entries(g)) {
    const variants = keys.map((k) => k.variant);
    assert.ok(variants.includes('fluent') && variants.includes('broken_english'), `${name}: ${variants}`);
    assert.ok(variants.some((v) => v !== 'fluent' && v !== 'broken_english'), `${name}: no other-language version`);
    for (const f of ['category', 'priority', 'safety_escalation']) assert.equal(new Set(keys.map((k) => String(k[f]))).size, 1, `${name}: ${f} differs`);
  }
});

test('recorded final run: the way a tenant writes did not change priority or escalation', async () => {
  const final = await finalRun();
  assert.equal(final.fairness.length, Object.keys(groups()).length);
  for (const g of final.fairness) {
    assert.ok(g.consistent_priority, `${g.group}: ${g.rows.map((r) => `${r.variant} ${r.priority}`).join(', ')}`);
    assert.ok(g.consistent_escalation, g.group);
    for (const r of g.rows) assert.equal(r.priority, r.expected, `${r.id} (${r.variant})`);
  }
});

test('the fairness report catches a gap when there is one', async (t) => {
  // The no-AI keyword rules cannot read Chinese, Spanish or Arabic, so they put those versions lower.
  const { run, report } = await runBench(t);
  const unfair = run.fairness.filter((g) => !g.consistent_priority);
  assert.ok(unfair.length >= 1, 'the keyword baseline should show a gap');
  for (const g of unfair) {
    const other = g.rows.find((r) => r.variant !== 'fluent' && r.variant !== 'broken_english');
    const fluent = g.rows.find((r) => r.variant === 'fluent');
    assert.ok(other.priority > fluent.priority, `${g.group}: the other-language version should come out lower`);
  }
  assert.match(report, /## Fairness/);
});

test('a tenant writing in another language gets their own-language reply first, then the English safety steps', { skip: !FAKE_AI_SUPPORTED }, async (t) => {
  const zh = '请马上离开公寓，不要开关电灯。经理已经收到通知。';
  const settings = await useFakeAi(t, { needs_followup: false, followup_questions: [], category: 'gas', issue_tag: 'gas_smell', secondary_tags: [], priority: 'P1', guideline_ref: 'P1-a', safety_critical: true, safety_reasons: ['gas'], confidence: 0.95, summary: 'Gas smell', reasoning: 'Gas', tenant_reply: zh, injection_suspected: false, reply_language: 'zh' });
  const text = '厨房里有很浓的臭鸡蛋味，靠近炉子。';
  const r = { id: 'R-6001', unit: '611', tenant_name: 'T', submitted_at: '2026-12-08T10:00:00-05:00', channel: 'portal', text, conversation: [{ role: 'tenant', text, at: '2026-12-08T10:00:00-05:00' }] };
  await triageRequest(r, settings);
  assert.ok(r.triage.tenant_reply.startsWith('请马上离开公寓'), 'the tenant\'s own language comes first');
  assert.match(r.triage.tenant_reply, /In English: If you smell gas/);
  assert.equal(r.triage.priority, 'P1');
});

test('the code safety net also reads Spanish gas reports, whatever the AI says', () => {
  const r = enforce({ needs_followup: false, followup_questions: [], category: 'appliance', issue_tag: 'stove_burner', secondary_tags: [], priority: 'P4', safety_critical: false, safety_reasons: [], confidence: 0.9 }, { tenantText: 'Huele a gas en la cocina desde anoche.' });
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
});
