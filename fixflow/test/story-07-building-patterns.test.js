// Story 7 [8 SP]: Detect building-wide patterns, and measure false alarms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPatterns, TAG_GROUPS } from '../src/patterns.js';
import { loadData, SIM } from '../src/data.js';
import { listRuns, getRunRaw } from '../src/eval.js';

const req = (id, unit, tag, day) => ({ id, unit, submitted_at: `2026-12-${String(day).padStart(2, '0')}T09:00:00-05:00`, status: 'awaiting_approval', triage: { issue_tag: tag } });
const scopes = (requests) => detectPatterns(requests).map((p) => `${p.type}: ${p.scope}`);

test('three units on one floor with low water pressure in the same week raise an alert', () => {
  const pats = detectPatterns([req('a', '403', 'low_water_pressure', 7), req('b', '411', 'low_water_pressure', 8), req('c', '418', 'low_water_pressure', 9)]);
  const hit = pats.find((p) => p.scope.startsWith('Floor 4') && p.group === 'water_pressure');
  assert.ok(hit);
  assert.ok(['a', 'b', 'c'].every((id) => hit.request_ids.includes(id)));
  assert.match(hit.recommended_action, /booster pump|PRV/);
});

test('same-wing clusters name the wing, and leaks up one pipe stack are caught', () => {
  assert.deepEqual(scopes([req('m1', '103', 'mice', 8), req('m2', '108', 'mice', 9), req('m3', '110', 'mice', 10)]), ['wing_cluster: Floor 1, west wing']);
  assert.deepEqual(scopes([req('s1', '115', 'ceiling_leak', 8), req('s2', '315', 'ceiling_leak', 9), req('s3', '515', 'ceiling_leak', 10)]), ['stack_cluster: Stack 15 (units 115, 315, 515)']);
});

test('look-alikes do not raise false alarms', () => {
  assert.deepEqual(scopes([req('m1', '103', 'mice', 8), req('m2', '108', 'mice', 9)]), [], 'two units are not a pattern');
  assert.deepEqual(scopes([req('m1', '103', 'mice', 8), req('m2', '108', 'low_water_pressure', 9), req('m3', '110', 'drain_clog', 10)]), [], 'different problems on one floor');
  assert.deepEqual(scopes([req('m1', '103', 'mice', 1), req('m2', '108', 'mice', 2), req('m3', '110', 'mice', 9)]), [], 'only one report this week');
  assert.deepEqual(scopes([req('s1', '115', 'cockroaches', 8), req('s2', '315', 'cockroaches', 9), req('s3', '515', 'cockroaches', 10)]), [], 'a pipe stack only matters for water lines');
});

test('on the recorded final run, every planted pattern is found and no decoy fires; hits and false alarms are counted separately', () => {
  const { complaints, patterns, decoys } = loadData();
  const run = listRuns()
    .filter((r) => r.status === 'done' && /final$/.test(r.run_id) && r.provider !== 'rules' && r.n >= complaints.length)
    .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))[0];
  assert.ok(run, 'no recorded final run in results/runs');
  const raw = getRunRaw(run.run_id);
  const detected = detectPatterns(raw.results.filter((r) => r.request?.triage).map((r) => r.request), SIM.now);
  const groupsOf = (tags) => new Set(tags.map((t) => Object.entries(TAG_GROUPS).find(([, g]) => g.tags.includes(t))?.[0]).filter(Boolean));

  const matched = new Set();
  for (const p of patterns) {
    const groups = groupsOf(p.issue_tags || []);
    const need = Math.min(2, (p.complaint_ids || []).length);
    const hit = detected.find((d) => groups.has(d.group) && (p.complaint_ids || []).filter((c) => d.case_ids.includes(c)).length >= need);
    assert.ok(hit, `planted pattern ${p.id} was not detected`);
    matched.add(hit.id);
  }
  for (const d of decoys) {
    const fired = detected.filter((x) => !matched.has(x.id) && x.case_ids.some((c) => (d.complaint_ids || []).includes(c)));
    assert.deepEqual(fired.map((x) => x.scope), [], `decoy ${d.id} raised an alert`);
  }
  const falseAlarms = detected.filter((d) => !matched.has(d.id));
  assert.equal(raw.metrics.pattern_recall, 1);
  assert.equal(raw.metrics.pattern_false_positives, falseAlarms.length, 'the test bench reports false alarms separately');
});
