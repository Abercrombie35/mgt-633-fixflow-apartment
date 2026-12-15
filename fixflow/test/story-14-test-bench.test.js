// Story 14 [8 SP]: Test bench: score the AI against the answer key.
// Runs the real bench command in rules mode (no AI, under a second) in a temp copy of the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from '../src/data.js';
import { listRuns } from '../src/eval.js';
import { runBench, finalRun } from './helpers/bench.js';

const FIELDS = ['followup', 'category', 'priority', 'technician', 'escalation'];
const tokens = (u) => (u?.input_tokens || 0) + (u?.cache_read_tokens || 0) + (u?.cache_write_tokens || 0);

test('the bench scores every case on each field and saves the run and a report table', async (t) => {
  const { run, report } = await runBench(t);
  assert.equal(run.status, 'done');
  assert.equal(run.results.length, loadData().complaints.length);
  for (const r of run.results) {
    for (const f of FIELDS) assert.ok('expected' in r.fields[f] && 'got' in r.fields[f] && 'pass' in r.fields[f], `${r.id}.${f}`);
    assert.equal(r.pass, FIELDS.every((f) => r.fields[f].pass), `${r.id}: a case passes only if every field passes`);
  }
  for (const m of ['followup_accuracy', 'category_accuracy', 'priority_accuracy', 'technician_accuracy', 'escalation_accuracy', 'safety_recall', 'pattern_recall', 'pattern_false_positives']) {
    assert.ok(m in run.metrics, m);
  }
  for (const line of ['Safety recall', 'Planted patterns detected', 'Cost per request', '## Photo traps', '## Fairness']) assert.ok(report.includes(line), line);
});

test('a wrong answer is marked wrong', async (t) => {
  const { run } = await runBench(t);
  // The no-AI keyword rules cannot read Chinese, so C66 (no heat, 62°F, in Chinese) comes out Low instead of Emergency.
  const c66 = run.results.find((r) => r.id === 'C66');
  assert.equal(c66.fields.priority.expected, 'P1');
  assert.notEqual(c66.fields.priority.got, 'P1');
  assert.equal(c66.fields.priority.pass, false);
  assert.equal(c66.pass, false);
  assert.ok(run.metrics.pass_rate < 1);
});

test('tokens and cost are recorded for every run, with photo cases counted separately', async (t) => {
  const { run } = await runBench(t);
  for (const k of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'cost_usd', 'cost_per_case', 'monthly_cost_100']) assert.ok(k in run.totals, k);
  assert.equal(run.photos.cases, 2);

  // On the recorded final AI run, a photo case costs far more tokens than a text-only case.
  const final = await finalRun();
  assert.ok(final.totals.cost_usd > 0);
  const textOnly = final.results.filter((r) => !r.photo);
  const avgText = textOnly.reduce((a, r) => a + tokens(r.usage), 0) / textOnly.length;
  assert.ok(final.photos.avg_input_tokens > avgText, `photo ${final.photos.avg_input_tokens} vs text ${avgText}`);
});

test('safety is held to 100%: on the recorded final run every safety case went to the manager', async () => {
  const final = await finalRun();
  assert.equal(final.metrics.safety_recall, 1);
  const safety = final.results.filter((r) => r.fields.escalation.expected);
  assert.ok(safety.length >= 10);
  for (const r of safety) assert.equal(r.fields.escalation.got, true, r.id);
});

test('the AI is compared with a no-AI keyword baseline on the same cases, and beats it', async () => {
  const total = loadData().complaints.length;
  const baseline = listRuns().find((r) => r.status === 'done' && r.provider === 'rules' && r.n === total);
  assert.ok(baseline, 'no recorded keyword baseline over all cases');
  const final = await finalRun();
  assert.ok(final.metrics.pass_rate > baseline.metrics.pass_rate, 'AI pass rate beats the baseline');
  assert.ok(final.metrics.safety_recall > baseline.metrics.safety_recall, 'AI safety recall beats the baseline');
});
