// Story 4 [5 SP]: Assign category and priority from public HUD NSPIRE guidelines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { enforce } from '../src/rules.js';
import { loadData } from '../src/data.js';
import { finalRun } from './helpers/bench.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const RULE_ID = /\b(P[1-4]-[a-z]|R\d{1,2})\b/g;
const definedRules = () => new Set([...loadData().guidelines.matchAll(/\*\*(P[1-4]-[a-z]|R\d{1,2})\b/g)].map((m) => m[1]));

test('the priority scale is the four NSPIRE severity levels, each with a deadline', () => {
  const p = loadData().taxonomy.priorities;
  assert.deepEqual(p.map((x) => [x.code, x.label, x.nspire_severity]), [
    ['P1', 'Emergency', 'Life-Threatening'], ['P2', 'Urgent', 'Severe'], ['P3', 'Routine', 'Moderate'], ['P4', 'Low', 'Low'],
  ]);
  const hours = p.map((x) => x.correct_within_hours);
  assert.deepEqual(hours, [...hours].sort((a, b) => a - b), 'more serious means a shorter deadline');
});

test('every issue tag has a default priority and a guideline reference; safety-critical tags default to Emergency', () => {
  const tags = loadData().taxonomy.categories.flatMap((c) => c.issue_tags.map((t) => ({ ...t, category: c.code })));
  assert.ok(tags.length > 50);
  for (const t of tags) {
    assert.ok(t.guideline_ref?.trim(), `${t.tag} has no guideline_ref`);
    assert.ok(['P1', 'P2', 'P3', 'P4'].includes(t.default_priority), t.tag);
    if (t.safety_critical) assert.equal(t.default_priority, 'P1', t.tag);
  }
});

test('every request gets exactly one category and one priority from the taxonomy', async () => {
  const { complaints, taxonomy, tagIndex, priorityIndex } = loadData();
  const categories = new Set(taxonomy.categories.map((c) => c.code));
  for (const c of complaints) {
    const r = { id: c.id, unit: c.unit, tenant_name: c.tenant_name, submitted_at: c.submitted_at, channel: c.channel, text: c.text, conversation: [{ role: 'tenant', text: c.text, at: c.submitted_at }] };
    await triageRequest(r, S);
    assert.ok(categories.has(r.triage.category), `${c.id}: ${r.triage.category}`);
    assert.equal(tagIndex[r.triage.issue_tag]?.category, r.triage.category, `${c.id}: tag and category disagree`);
    assert.ok(priorityIndex[r.triage.priority], `${c.id}: ${r.triage.priority}`);
    assert.equal(r.triage.priority_label, priorityIndex[r.triage.priority].label);
  }
});

test('code corrects an answer outside the taxonomy', () => {
  const base = { needs_followup: false, followup_questions: [], secondary_tags: [], safety_critical: false, safety_reasons: [], confidence: 0.9 };
  assert.equal(enforce({ ...base, category: 'plumbing', issue_tag: 'made_up_tag', priority: 'P3' }, { tenantText: 'x' }).triage.issue_tag, 'other');
  assert.equal(enforce({ ...base, category: 'plumbing', issue_tag: 'cockroaches', priority: 'P3' }, { tenantText: 'roaches' }).triage.category, 'pest');
  assert.equal(enforce({ ...base, category: 'plumbing', issue_tag: 'faucet_drip', priority: 'P9' }, { tenantText: 'drip' }).triage.priority, 'P2');
});

test('recorded final run: every reason cites a rule that exists in the guidelines', async () => {
  const defined = definedRules();
  assert.ok(defined.size > 30);
  for (const r of (await finalRun()).results) {
    const ref = r.request.triage.guideline_ref;
    const cited = [...ref.matchAll(RULE_ID)].map((m) => m[1]);
    assert.ok(cited.length, `${r.id}: no rule cited in "${ref}"`);
    for (const id of cited) assert.ok(defined.has(id), `${r.id} cites ${id}, which is not in data/guidelines.md`);
  }
});

test('the answer key cites the same guidelines', () => {
  const defined = definedRules();
  for (const k of loadData().answerKey) {
    const cited = [...String(k.guideline_ref).matchAll(RULE_ID)].map((m) => m[1]);
    assert.ok(cited.length, `${k.id}: no rule cited`);
    for (const id of cited) assert.ok(defined.has(id), `${k.id} cites ${id}`);
  }
});

test('recorded final run: category and priority match the answer key on every case', async () => {
  const key = Object.fromEntries(loadData().answerKey.map((k) => [k.id, k]));
  const results = (await finalRun()).results;
  assert.equal(results.length, loadData().complaints.length);
  for (const r of results) {
    const k = key[r.id];
    assert.equal(r.request.triage.category, k.category, `${r.id} category`);
    const ok = [k.priority, ...(k.acceptable_priorities || [])];
    assert.ok(ok.includes(r.request.triage.priority), `${r.id}: priority ${r.request.triage.priority}, key ${ok}`);
  }
});
