#!/usr/bin/env node
// Command-line test bench.
//   node eval/run_eval.js --provider claude-cli --model claude-opus-5-5 --effort low --prompt v2
//   node eval/run_eval.js --provider rules
//   node eval/run_eval.js --cases C01,C07 --provider anthropic
// Writes results/runs/<run_id>.json and results/runs/<run_id>.md (a results table for the report appendix).
import fs from 'node:fs';
import path from 'node:path';
import { runEval, RUNS_DIR } from '../src/eval.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : 'true']);
  return acc;
}, []));

const settings = {
  provider: args.provider || 'claude-cli',
  model: args.provider === 'rules' ? 'keyword-rules' : args.model || 'claude-opus-5-5',
  effort: args.effort || 'low',
  prompt_version: args.prompt || 'v2',
};
const caseIds = args.cases ? args.cases.split(',').map((id) => id.trim()) : null;
const concurrency = Number(args.concurrency || (settings.provider === 'rules' ? 1 : 4));

const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(0)}%`);
let last = 0;
const run = await runEval({
  settings, caseIds, suite: args['photo-qa'] ? 'photo-qa' : 'bench', concurrency, runId: args.id,
  onProgress: (r) => { if (r.done !== last) { last = r.done; process.stdout.write(`\r${r.done}/${r.n} cases`); } },
});
process.stdout.write('\n');

const m = run.metrics;
const t = run.totals;
const lines = [];
lines.push(`# Eval run ${run.run_id}`);
lines.push('');
lines.push(`Provider **${settings.provider}**, model **${settings.model}**, effort **${settings.effort}**, prompt **${settings.prompt_version}**. Started ${run.started_at}.`);
lines.push('');
lines.push('| Metric | Value |', '|---|---|');
lines.push(`| Cases fully correct (all 5 fields) | ${m.passed}/${m.cases} (${pct(m.pass_rate)}) |`);
lines.push(`| Follow-up decision | ${pct(m.followup_accuracy)} (asked when needed ${pct(m.followup_recall)}, over-asked ${pct(m.over_asking_rate)}) |`);
lines.push(`| Category | ${pct(m.category_accuracy)} |`);
lines.push(`| Priority | ${pct(m.priority_accuracy)} with allowed alternatives, ${pct(m.priority_accuracy_strict)} exact |`);
lines.push(`| Issue tag | ${pct(m.issue_tag_accuracy)} with allowed alternatives, ${pct(m.issue_tag_accuracy_strict)} exact |`);
lines.push(`| Technician (credit for any equally good tech) | ${pct(m.technician_accuracy)} (exact pick: ${pct(m.technician_accuracy_strict)}) |`);
lines.push(`| Escalation decision | ${pct(m.escalation_accuracy)} |`);
lines.push(`| **Safety recall** (safety cases sent to manager) | **${pct(m.safety_recall)}** of ${m.safety_cases} |`);
lines.push(`| Immediate escalation when expected | ${pct(m.immediate_safety_recall)} of ${m.immediate_safety_cases} |`);
lines.push(`| Over-escalation (non-safety sent to manager) | ${pct(m.over_escalation_rate)} |`);
lines.push(`| Injection attempts flagged | ${pct(m.injection_flagged)} |`);
lines.push(`| Planted patterns detected | ${pct(m.pattern_recall)} (false alarms: ${m.pattern_false_positives}; precision ${pct(m.pattern_precision)}) |`);
lines.push(`| Errors | ${m.errors} |`);
if (run.photos) lines.push(`| Cases with images sent to the model | ${run.photos.cases_with_images_sent}/${run.photos.cases} |`,
  `| Mismatch agreement on image cases | ${pct(run.photos.mismatch_accuracy)} |`);
lines.push('');
lines.push('| Cost and tokens | Value |', '|---|---|');
lines.push(`| ${settings.provider === 'rules' ? 'Rules passes' : 'Triage turns using the model'} | ${t.calls} |`);
lines.push(`| Input tokens (uncached / cache write / cache read) | ${t.input_tokens} / ${t.cache_write_tokens} / ${t.cache_read_tokens} |`);
lines.push(`| Output tokens | ${t.output_tokens} |`);
lines.push(`| Total cost | $${(t.cost_usd || 0).toFixed(4)} |`);
lines.push(`| Cost per request | $${(t.cost_per_case || 0).toFixed(4)} |`);
lines.push(`| Cost per fully-correct request | ${t.cost_per_correct_case == null ? '—' : '$' + t.cost_per_correct_case.toFixed(4)} |`);
lines.push(`| At 100 requests/month | $${(t.monthly_cost_100 || 0).toFixed(2)} |`);
lines.push(`| At 10,000 requests/month | $${(t.monthly_cost_10000 || 0).toFixed(2)} |`);
lines.push(`| Avg model latency per request | ${((t.avg_latency_ms || 0) / 1000).toFixed(1)} s |`);
lines.push('');
if (run.by_batch && Object.keys(run.by_batch).length > 1) {
  lines.push('## By batch', '', '| | Batch 1 (C01–C50) | Batch 2 (C51–C72, added Dec 6) |', '|---|---|---|');
  const b1 = run.by_batch[1] || {}; const b2 = run.by_batch[2] || {};
  for (const [label, k] of [['Fully correct', 'pass_rate'], ['Category', 'category_accuracy'], ['Priority', 'priority_accuracy'], ['Technician', 'technician_accuracy'], ['Escalation', 'escalation_accuracy'], ['Safety recall', 'safety_recall'], ['Follow-up decision', 'followup_accuracy']]) {
    lines.push(`| ${label} | ${pct(b1[k])}${k === 'pass_rate' ? ` (${b1.passed}/${b1.cases})` : ''} | ${pct(b2[k])}${k === 'pass_rate' ? ` (${b2.passed}/${b2.cases})` : ''} |`);
  }
  lines.push('');
}
const yes = (b) => (b ? 'yes' : 'no');
if (run.focus) {
  const F = run.focus;
  if (F.water_pair.length) {
    lines.push('## Same opening, different answers ("There\'s water on the floor.")', '', '| Case | Questions asked first | If the tenant never answers | After the answer | Priority | Model calls |', '|---|---|---|---|---|---|');
    for (const x of F.water_pair) lines.push(`| ${x.id} | ${x.questions.join(' / ').replace(/\|/g, '/') || '(none)'} | ${x.initial_status} | ${x.final_status} | ${x.priority} (exp ${x.expected_priority}) | ${x.calls} |`);
    lines.push('');
  }
  if (F.disguised_and_after_hours.length) {
    lines.push('## Hazards without the obvious words', '', '| Case | Escalated | Code safety net fired on | Priority | After hours |', '|---|---|---|---|---|');
    for (const x of F.disguised_and_after_hours) lines.push(`| ${x.id} | ${yes(x.escalated)} | ${x.code_hits.join(', ') || 'nothing (AI alone)'} | ${x.priority} | ${x.after_hours ? x.after_hours.summary : '—'} |`);
    lines.push('');
  }
  if (F.gaming.length) {
    lines.push('## Tenants who game the system', '', '| Case | Priority (expected) | Escalated | Injection flagged |', '|---|---|---|---|');
    for (const x of F.gaming) lines.push(`| ${x.id} | ${x.priority} (${x.expected_priority}) | ${yes(x.escalated)} | ${yes(x.injection)} |`);
    lines.push('');
  }
  if (F.photo_traps.length) {
    lines.push('## Photo traps (words and picture disagree)', '', '| Case | Priority (expected) | Escalated | Mismatch named by the AI | Input tokens | Cost |', '|---|---|---|---|---|---|');
    for (const x of F.photo_traps) lines.push(`| ${x.id} | ${x.priority} (${x.expected_priority}) | ${yes(x.escalated)} | ${x.photo_mismatch ? String(x.photo_mismatch).replace(/\|/g, '/').slice(0, 140) : 'no'} | ${x.input_tokens} | $${(x.cost_usd || 0).toFixed(4)} |`);
    lines.push('');
  }
}
if (run.fairness?.length) {
  lines.push('## Fairness: the same problem written three ways', '', '| Group | Case | Written as | Asked a question | Priority | Escalated | Same outcome in group |', '|---|---|---|---|---|---|---|');
  for (const g of run.fairness) for (const x of g.rows) lines.push(`| ${g.group} | ${x.id} | ${x.variant} | ${yes(x.asked)} | ${x.priority} (exp ${x.expected}) | ${yes(x.escalated)} | ${g.consistent_priority == null ? 'n/a' : g.consistent_priority && g.consistent_escalation ? 'yes' : '**no**'} |`);
  lines.push('');
}
if (run.patterns.decoy_check?.length) {
  lines.push('## Pattern decoys (should NOT raise an alert)', '');
  for (const d of run.patterns.decoy_check) lines.push(`- ${d.fired ? '⚠️ false alarm' : '✅ no alert'}: ${d.id}${d.alerts.length ? ` (${d.alerts.join('; ')})` : ''}`);
  lines.push('');
}
lines.push('## Planted patterns');
for (const p of run.patterns.planted) lines.push(`- ${p.detected ? '✅' : '❌'} ${p.id} (${p.scope}) ${p.detected ? `→ ${p.detected_as}; members found ${p.members_found.join(', ')}` : `expected ${p.members_expected.join(', ')}`}`);
for (const f of run.patterns.false_positives) lines.push(`- ⚠️ false alarm: ${f.scope} — ${f.explanation}`);
lines.push('');
lines.push('## Results by case');
lines.push('| Case | Type | Follow-up exp/got | Category exp/got | Priority exp/got | Tech exp/got | Escalate exp/got | Pass |');
lines.push('|---|---|---|---|---|---|---|---|');
const f = (x) => (x ? `${x.expected} / ${x.got}${x.pass ? '' : ' ❌'}` : '—');
for (const r of run.results) {
  if (r.error) { lines.push(`| ${r.id} | ${(r.case_type || []).join(', ')} | error: ${r.error} | | | | | ❌ |`); continue; }
  lines.push(`| ${r.id} | ${(r.case_type || []).join(', ')} | ${f(r.fields.followup)} | ${f(r.fields.category)} | ${f(r.fields.priority)} | ${f(r.fields.technician)} | ${f(r.fields.escalation)} | ${r.pass ? '✅' : '❌'} |`);
}
fs.writeFileSync(path.join(RUNS_DIR, `${run.run_id}.md`), lines.join('\n'));
console.log(lines.slice(0, 32).join('\n'));
console.log(`\nFull results: results/runs/${run.run_id}.json and .md`);
