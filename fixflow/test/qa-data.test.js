import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { ROOT, loadData, unitInfo } from '../src/data.js';
import { selectCases, summarize } from '../src/eval.js';
import { requestImages } from '../src/photo-files.js';
import { detectPatterns } from '../src/patterns.js';
import { enforce, safetyScan, statedIndoorTempF } from '../src/rules.js';

const { complaints, answerKey, tagIndex, priorityIndex, guidelines, patterns } = loadData();

test('all 72 benchmark complaints have matching labels, valid units and valid rule references', () => {
  assert.equal(complaints.length, 72);
  assert.equal(new Set(complaints.map((c) => c.id)).size, 72);
  assert.deepEqual(answerKey.map((k) => k.id), complaints.map((c) => c.id));
  for (const [i, c] of complaints.entries()) {
    const key = answerKey[i];
    assert.equal(key.category, tagIndex[key.issue_tag]?.category, c.id);
    assert.ok(priorityIndex[key.priority], c.id);
    assert.equal(typeof key.needs_followup, 'boolean', c.id);
    assert.equal(typeof key.safety_escalation, 'boolean', c.id);
    assert.ok(unitInfo(c.unit), c.id);
    for (const pr of key.acceptable_priorities || []) assert.ok(priorityIndex[pr], `${c.id} ${pr}`);
    for (const tag of key.acceptable_tags || []) assert.equal(tagIndex[tag]?.category, key.category, `${c.id} ${tag}`);
    for (const match of key.guideline_ref.matchAll(/\b(P[1-4]-[a-k]|R\d+)\b/g)) assert.ok(guidelines.includes(`**${match[1]} `), `${c.id} ${match[1]}`);
    if (key.priority === 'P1' || tagIndex[key.issue_tag].safety_critical) assert.equal(key.safety_escalation, true, c.id);
    if (key.needs_followup) assert.ok(c.followup_answer, c.id);
    if (c.photo_file) assert.equal(requestImages([`/data/${c.photo_file}`]).length, 1, c.id);
    for (const id of key.pattern_ids) assert.ok(patterns.find((p) => p.id === id)?.complaint_ids.includes(c.id), `${c.id} ${id}`);
  }
});

test('the 50 second-model labels have complete, consistent types and retain two known disputes', () => {
  const rows = JSON.parse(fs.readFileSync(new URL('../data/labels_labeler_b.json', import.meta.url), 'utf8'));
  assert.deepEqual(rows.map((r) => r.id), complaints.slice(0, 50).map((c) => c.id));
  for (const row of rows) {
    assert.equal(row.category, tagIndex[row.issue_tag]?.category, row.id);
    assert.ok(priorityIndex[row.priority], row.id);
    assert.equal(typeof row.safety_escalation, 'boolean', row.id);
    assert.equal(typeof row.needs_followup, 'boolean', row.id);
  }
  const safetyDiffs = rows.filter((r, i) => r.safety_escalation !== answerKey[i].safety_escalation).map((r) => r.id);
  assert.deepEqual(safetyDiffs, ['C12', 'C49']);
});

test('eight labeled photo scenarios exercise all seven readable JPEGs', () => {
  const rows = selectCases(null, 'photo-qa');
  assert.equal(rows.length, 8);
  assert.equal(new Set(rows.map(({ c }) => c.photo_file)).size, 7);
  for (const { c, key } of rows) {
    assert.equal(requestImages([`/data/${c.photo_file}`]).length, 1, c.id);
    assert.ok(unitInfo(c.unit), c.id);
    assert.equal(tagIndex[key.issue_tag]?.category, key.category, c.id);
    assert.ok(priorityIndex[key.priority], c.id);
    for (const tag of key.acceptable_tags || []) assert.equal(tagIndex[tag]?.category, key.category, c.id);
    if (key.needs_followup) assert.ok(c.followup_answer, c.id);
    if (key.priority === 'P1') assert.equal(key.safety_escalation, true, c.id);
  }
});

test('labeling page and spreadsheet stay synchronized with cases and taxonomy', () => {
  const result = spawnSync(process.execPath, ['labeling/sync-data.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

test('failed cases remain in denominators and late escalation differs from immediate escalation', () => {
  const yes = { got: true, expected: true, pass: true };
  const results = [
    { error: 'Simulated provider failure', expected: { safety: true, followup: true, immediate: true }, fields: {} },
    { expected: { safety: true, followup: true, immediate: true }, fields: { escalation: yes, followup: yes }, initial: { escalated: false } },
  ];
  const { metrics } = summarize(results, { provider: 'fixture' });
  assert.equal(metrics.safety_recall, 0.5);
  assert.equal(metrics.followup_recall, 0.5);
  assert.equal(metrics.immediate_safety_recall, 0);
});

test('temperature thresholds handle exact limits, Celsius, and outdoor readings', () => {
  assert.equal(statedIndoorTempF('It is 40°F outside. Thermostat reads 66°F.'), 66);
  assert.equal(statedIndoorTempF('The room is at 17°C.'), 62.6);
  assert.equal(statedIndoorTempF('Thermostat reads 64.5.'), 64.5);
  const base = { category: 'hvac', issue_tag: 'no_heat', priority: 'P2', safety_critical: false, confidence: 0.9 };
  const submittedAt = '2026-12-10T11:00:00-05:00';
  assert.equal(enforce(base, { tenantText: 'No heat. Thermostat reads 64°F.', submittedAt }).triage.priority, 'P2');
  assert.equal(enforce(base, { tenantText: 'No heat. Thermostat reads 63.9°F.', submittedAt }).triage.priority, 'P1');
  assert.equal(enforce(base, { tenantText: 'No heat. Thermostat reads 63.9°F.', submittedAt: '2026-07-10T11:00:00-04:00' }).triage.priority, 'P2');
});

test('a removed alarm and an ordinary appliance use of gas classify differently', () => {
  assert.ok(safetyScan('The smoke alarm kept going off when I cooked. I took it down.').some((h) => h.id === 'smoke-alarm-off'));
  assert.deepEqual(safetyScan('My natural gas range has one dead burner and there is no gas smell.'), []);
});

test('multiple labels on one request count as one event in the same pattern group', () => {
  const input = [{ id: 'Q-test', unit: '501', submitted_at: '2026-12-09T09:00:00-05:00',
    triage: { issue_tag: 'leak_under_sink', secondary_tags: ['ceiling_leak', 'ceiling_leak'] } }];
  assert.ok(detectPatterns(input).every((p) => p.type !== 'repeat_unit' || p.scope !== 'Unit 501'));
});
