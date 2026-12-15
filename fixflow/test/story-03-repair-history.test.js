// Story 3 [3 SP]: Check the unit's repair history during triage. Uses the no-AI rules provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { detectPatterns } from '../src/patterns.js';
import { loadData, unitHistory } from '../src/data.js';

const S = { provider: 'rules', model: 'keyword-rules', effort: 'low', prompt_version: 'v2' };
const NOW = '2026-12-11T17:00:00-05:00';
const request = (unit, text) => ({ id: `R-${unit}`, unit, tenant_name: 'T', submitted_at: NOW, channel: 'portal', text, conversation: [{ role: 'tenant', text, at: NOW }] });

function unitWithNoHistory() {
  const seen = new Set(loadData().history.map((h) => String(h.unit)));
  for (let f = 1; f <= 6; f++) for (let s = 1; s <= 25; s++) {
    const u = `${f}${String(s).padStart(2, '0')}`;
    if (!seen.has(u)) return u;
  }
  throw new Error('every unit has history');
}

test("triage looks up the unit's own past repairs, newest first", async () => {
  const r = request('312', 'The heat is out again in my apartment, the radiator is cold.');
  await triageRequest(r, S);
  assert.ok(r.history.length > 0);
  assert.ok(r.history.every((h) => String(h.unit) === '312'));
  const dates = r.history.map((h) => h.date);
  assert.deepEqual(dates, [...dates].sort().reverse());
  assert.deepEqual(r.history.map((h) => h.id), unitHistory('312', 10).map((h) => h.id));
});

test('the AI is shown that history (or told there is none)', async () => {
  const r = request('312', 'The heat is out again in my apartment, the radiator is cold.');
  await triageRequest(r, S);
  const prompt = r.llm.prompt_sent.user;
  assert.match(prompt, /Repair history for this unit \(newest first\):/);
  for (const h of r.history.slice(0, 8)) assert.ok(prompt.includes(`${h.date} ${h.category}/${h.issue_tag}`), h.id);

  const fresh = request(unitWithNoHistory(), 'The heat is out in my apartment.');
  await triageRequest(fresh, S);
  assert.match(fresh.llm.prompt_sent.user, /Repair history for this unit: none on file\./);
});

test('a repeat problem in the same unit is flagged, with the past repairs as evidence', async () => {
  const r = request('312', 'The heat is out again in my apartment, the radiator is cold.');
  await triageRequest(r, S);
  const repeat = detectPatterns([r]).find((p) => p.type === 'repeat_unit' && p.scope === 'Unit 312');
  assert.ok(repeat, 'expected a repeat-unit alert for 312');
  assert.equal(repeat.group, 'heat');
  assert.ok(repeat.history_ids.length >= 2);
  assert.ok(repeat.request_ids.includes(r.id));

  const fresh = request(unitWithNoHistory(), 'The heat is out in my apartment.');
  await triageRequest(fresh, S);
  assert.ok(!detectPatterns([fresh]).some((p) => p.type === 'repeat_unit'), 'one report with no past repairs is not a repeat');
});

test('the manager gets the history together with the draft work order', async () => {
  const r = request('312', 'The heat is out again in my apartment, the radiator is cold.');
  await triageRequest(r, S);
  assert.equal(r.work_order?.status, 'draft');
  assert.ok(r.history.length > 0, 'history travels with the request the manager approves');
});
