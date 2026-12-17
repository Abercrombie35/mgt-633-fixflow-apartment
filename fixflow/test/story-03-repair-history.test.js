// Story 3 [3 SP]: Check the unit's repair history during triage. Uses the no-AI rules provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { triageRequest } from '../src/triage.js';
import { detectPatterns } from '../src/patterns.js';
import { loadData, unitHistory } from '../src/data.js';
import { MAX_LISTED, relatedHistory, replayWorkOrderHistory, workOrderHistory } from '../src/history.js';
import { getRunRaw } from '../src/eval.js';
import { startServer } from './helpers/server.js';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

// Unit 312's history (data/repair_history.json): RH-0229, RH-0213 and RH-0202 are heating repairs in the
// last 6 months; RH-0162 (dead outlet) and RH-0107 (broken window) are unrelated to a heating problem.
test('the draft work order lists the related past repairs, newest first, and calls out a repeat problem', async () => {
  const r = request('312', 'The heat is out again in my apartment, the radiator is cold.');
  await triageRequest(r, S);
  const wo = r.work_order;
  assert.equal(wo.status, 'draft', 'still a draft: nothing is dispatched');
  assert.deepEqual(wo.related_history, ['RH-0229', 'RH-0213', 'RH-0202']);
  assert.match(wo.description, /Repeat problem: 3 related repairs in this unit in the last 6 months\. Newest first:/);
  const at = (id) => wo.description.indexOf(`(${id})`);
  assert.ok(at('RH-0229') > 0 && at('RH-0229') < at('RH-0213') && at('RH-0213') < at('RH-0202'), 'newest first');
  assert.match(wo.description, /2026-11-24: No heat again; zone valve not opening\. Fixed: Replaced zone valve actuator head again/);
  assert.ok(!wo.description.includes('RH-0162') && !wo.description.includes('RH-0107'), 'unrelated repairs are left out');
  assert.ok(wo.description.startsWith(`${r.triage.summary}\n\nTenant reported:`), 'the history comes after the problem itself');
});

test('a problem with no related past repairs gets no history section', async () => {
  const faucet = request('312', 'The kitchen faucet drips all night.');
  await triageRequest(faucet, S);
  assert.deepEqual(faucet.work_order.related_history, []);
  assert.doesNotMatch(faucet.work_order.description, /past repairs|Repeat problem/);

  const fresh = request(unitWithNoHistory(), 'The heat is out in my apartment.');
  await triageRequest(fresh, S);
  assert.deepEqual(fresh.work_order.related_history, []);
  assert.doesNotMatch(fresh.work_order.description, /past repairs|Repeat problem/);
});

test('one older related repair is listed, but not called a repeat', async () => {
  const r = request('522', 'My dryer is not heating up.');
  await triageRequest(r, S);
  assert.deepEqual(r.work_order.related_history, ['RH-0001']);
  assert.match(r.work_order.description, /Related past repairs in this unit, newest first:\n- 2025-06-11: Dryer not heating\. Fixed: Replaced heating element; cleaned vent\. \(RH-0001\)/);
  assert.doesNotMatch(r.work_order.description, /Repeat problem/);
});

test('with many related repairs, the newest three are listed and the rest are counted', () => {
  const { history } = loadData();
  const counts = {};
  for (const h of history) counts[`${h.unit}|${h.category}`] = (counts[`${h.unit}|${h.category}`] || 0) + 1;
  const key = Object.keys(counts).find((k) => counts[k] > MAX_LISTED);
  assert.ok(key, 'the data has a unit with more than three repairs in one category');
  const [unit, category] = key.split('|');
  const related = relatedHistory(unit, { category, issue_tag: null });
  assert.ok(related.length > MAX_LISTED);
  const { note, ids } = workOrderHistory(unit, { category, issue_tag: null }, NOW);
  assert.deepEqual(ids, related.slice(0, MAX_LISTED).map((h) => h.id));
  for (const h of related.slice(MAX_LISTED)) assert.ok(!note.includes(h.id), `${h.id} is counted, not listed`);
  assert.ok(note.endsWith(`- …and ${related.length - MAX_LISTED} older (see the unit's repair history).`));
});

// The demo week replays the final test-bench run, recorded before work orders listed past repairs.
const FINAL = 'opus55-v4-120-final';

function assertHistoryAdded(shown, recorded) {
  const { note, ids } = workOrderHistory(recorded.unit, recorded.triage, recorded.submitted_at);
  assert.deepEqual(shown.work_order.related_history, ids);
  assert.equal(shown.work_order.description, note ? `${recorded.work_order.description}\n\n${note}` : recorded.work_order.description);
  return ids.length > 0;
}

test('the recorded demo week gets the same history in its work orders, and the recorded run is not changed', () => {
  const raw = getRunRaw(FINAL);
  const before = JSON.stringify(raw);
  let withHistory = 0;
  for (const res of raw.results) {
    if (!res.request?.work_order) continue;
    const shown = replayWorkOrderHistory(res.request);
    if (assertHistoryAdded(shown, res.request)) withHistory += 1;
    assert.equal(shown.triage.tenant_reply, res.request.triage.tenant_reply, 'the AI reply is not touched');
  }
  assert.ok(withHistory >= 10, `expected many recorded work orders with related history, got ${withHistory}`);
  assert.equal(JSON.stringify(raw), before, 'the recorded run itself is not changed');
});

test('"Load this week\'s requests" and the online demo show the history in the work orders', async (t) => {
  const recorded = Object.fromEntries(getRunRaw(FINAL).results.map((x) => [x.id, x.request]));
  const app = await startServer(t, { runs: [FINAL] });
  assert.equal((await app.post('/api/demo/load-week', {})).body.source, FINAL);
  const week = (await app.get('/api/requests')).body;

  const out = await mkdtemp(path.join(os.tmpdir(), 'fixflow-web-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, ['web/build.mjs', out], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  const demoWeek = JSON.parse(await readFile(path.join(out, 'data.json'), 'utf8')).week;

  for (const shownWeek of [week, demoWeek]) {
    let withHistory = 0;
    for (const r of shownWeek) if (r.work_order && recorded[r.source_case_id]) withHistory += assertHistoryAdded(r, recorded[r.source_case_id]) ? 1 : 0;
    assert.ok(withHistory >= 10);
  }
});
