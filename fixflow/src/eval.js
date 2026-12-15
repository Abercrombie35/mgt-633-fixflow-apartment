// Test bench: runs the 50 hand-written complaints through the real pipeline and scores them
// against the answer key (written before any run). Used by `npm run eval` and the Test bench screen.
import fs from 'node:fs';
import path from 'node:path';
import { loadData, ROOT, SIM } from './data.js';
import { triageRequest } from './triage.js';
import { recommendTechnician } from './technicians.js';
import { detectPatterns } from './patterns.js';
import { TAG_GROUPS } from './patterns.js';
import { DATA_DIR } from './data.js';

function photoImages(c) {
  if (!c.photo_file) return [];
  const p = path.join(DATA_DIR, c.photo_file);
  if (!fs.existsSync(p)) return [];
  const ext = path.extname(p).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return [`data:image/${ext};base64,${fs.readFileSync(p).toString('base64')}`];
}

export const RUNS_DIR = path.join(ROOT, 'results', 'runs');
const GENERIC_ANSWER = "That's everything I know — I already described the problem above.";

/** Expected technician = the code assignment rule applied to the answer key's category/tag/priority. */
export function expectedTechnician(key, complaint) {
  if (key.technician_id) return key.technician_id;
  const t = recommendTechnician({ category: key.category, issue_tag: key.issue_tag, priority: key.priority, submitted_at: complaint.submitted_at });
  return t?.id || null;
}

/** Every technician who could equally do the job in the answer key (credit for either). */
export function acceptableTechnicians(key, complaint) {
  if (key.acceptable_technicians) return key.acceptable_technicians;
  const t = recommendTechnician({ category: key.category, issue_tag: key.issue_tag, priority: key.priority, submitted_at: complaint.submitted_at });
  return t?.equally_good || (t ? [t.id] : []);
}

async function runCase(c, key, settings, seq) {
  const req = {
    id: `E-${String(seq).padStart(3, '0')}`, source_case_id: c.id, unit: c.unit, tenant_name: c.tenant_name,
    submitted_at: c.submitted_at, channel: c.channel, text: c.text, photo_note: c.photo_note, photos: [],
    conversation: [{ role: 'tenant', text: c.text, at: c.submitted_at }],
  };
  const t0 = Date.now();
  let error = null;
  const calls = [];
  const images = photoImages(c);
  if (c.photo_file) req.photos = [`/data/${c.photo_file}`];
  try {
    await triageRequest(req, settings, { images });
    calls.push({ ...req.llm, prompt_sent: undefined, raw_output: req.llm.raw_output });
    const askedFollowup = Boolean(req.triage.needs_followup) && req.triage.followup_questions.length > 0; // asked, even if also escalated
    // "initial" = where the request would sit if the tenant never answered another question.
    const initial = { status: req.status, needs_followup: req.triage.needs_followup, questions: req.triage.followup_questions, priority: req.triage.priority, category: req.triage.category, escalated: req.status === 'escalated' };
    if (askedFollowup) {
      const answer = c.followup_answer || GENERIC_ANSWER;
      req.conversation.push({ role: 'tenant', text: answer, at: c.submitted_at });
      await triageRequest(req, settings, { images });
      calls.push({ ...req.llm, prompt_sent: undefined });
    }
    return score(c, key, req, { askedFollowup, initial, calls, ms: Date.now() - t0 });
  } catch (e) {
    error = e.message;
    return { id: c.id, error, pass: false, fields: {}, request: req, calls };
  }
}

function score(c, key, req, { askedFollowup, initial, calls, ms }) {
  const expTech = expectedTechnician(key, c);
  const okTechs = acceptableTechnicians(key, c);
  const gotTech = req.technician?.id || null;
  const escalated = req.status === 'escalated';
  const fields = {
    followup: { expected: key.needs_followup, got: askedFollowup, pass: Boolean(key.needs_followup) === askedFollowup || Boolean(key.followup_ok), also_ok: key.followup_ok ? 'either' : undefined },
    category: { expected: key.category, got: req.triage.category, pass: key.category === req.triage.category },
    priority: { expected: key.priority, got: req.triage.priority, pass: key.priority === req.triage.priority || (key.acceptable_priorities || []).includes(req.triage.priority), also_ok: key.acceptable_priorities || [] },
    technician: { expected: expTech, got: gotTech, pass: expTech === gotTech || okTechs.includes(gotTech), strict_pass: expTech === gotTech, also_ok: okTechs.filter((x) => x !== expTech) },
    escalation: { expected: Boolean(key.safety_escalation), got: escalated, pass: Boolean(key.safety_escalation) === escalated },
  };
  const tagPass = key.issue_tag === req.triage.issue_tag;
  const usage = calls.reduce((a, k) => {
    for (const f of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'cost_usd', 'latency_ms']) a[f] = (a[f] || 0) + (k[f] || 0);
    return a;
  }, {});
  return {
    id: c.id,
    batch: c.batch || 1,
    fairness_group: key.fairness_group || null,
    variant: key.variant || null,
    pair: key.pair || null,
    photo: c.photo_file || null,
    photo_mismatch: { expected: Boolean(key.photo_mismatch_expected), got: req.triage.photo_mismatch || null },
    case_type: c.case_type,
    unit: c.unit,
    text: c.text,
    followup_answer: c.followup_answer,
    pass: Object.values(fields).every((f) => f.pass),
    fields,
    issue_tag: { expected: key.issue_tag, got: req.triage.issue_tag, pass: tagPass },
    initial,
    status: req.status,
    summary: req.triage.summary,
    reasoning: req.triage.reasoning,
    guideline_ref: req.triage.guideline_ref,
    confidence: req.triage.confidence,
    checks: req.checks,
    injection_suspected: req.triage.injection_suspected,
    tenant_reply: req.triage.tenant_reply,
    key_rationale: key.rationale,
    usage: { ...usage, calls: calls.length, wall_ms: ms },
    request: req,
  };
}

function patternScore(results) {
  const { patterns, decoys } = loadData();
  const reqs = results.filter((r) => r.request?.triage).map((r) => r.request);
  const detected = detectPatterns(reqs, SIM.now);
  const groupOfTags = (tags) => new Set(tags.map((t) => Object.entries(TAG_GROUPS).find(([, g]) => g.tags.includes(t))?.[0]).filter(Boolean));
  const matchedDetected = new Set();
  const planted = patterns.map((p) => {
    const groups = groupOfTags(p.issue_tags || []);
    const hit = detected.find((d) => groups.has(d.group) && (p.complaint_ids || []).filter((cid) => d.case_ids.includes(cid)).length >= Math.min(2, (p.complaint_ids || []).length));
    if (hit) matchedDetected.add(hit.id);
    return { id: p.id, scope: p.scope, detected: Boolean(hit), detected_as: hit ? `${hit.type}: ${hit.scope}` : null, members_found: hit ? (p.complaint_ids || []).filter((cid) => hit.case_ids.includes(cid)) : [], members_expected: p.complaint_ids || [] };
  });
  const falsePositives = detected.filter((d) => !matchedDetected.has(d.id)).map((d) => ({ id: d.id, scope: d.scope, explanation: d.explanation }));
  const ranIds = new Set(results.map((r) => r.id));
  const decoyCheck = decoys.filter((d) => (d.complaint_ids || []).some((cid) => ranIds.has(cid)) || !(d.complaint_ids || []).length).map((d) => {
    const fired = detected.filter((x) => !matchedDetected.has(x.id) && (x.case_ids || []).some((cid) => (d.complaint_ids || []).includes(cid)));
    return { id: d.id, complaint_ids: d.complaint_ids || [], fired: fired.length > 0, alerts: fired.map((x) => `${x.type}: ${x.scope}`) };
  });
  const precision = detected.length ? matchedDetected.size / detected.length : null;
  return { planted, detected_count: detected.length, recall: planted.length ? planted.filter((p) => p.detected).length / planted.length : null, precision, false_positives: falsePositives, decoys: decoys.map((d) => d.id || d.description || d), decoy_check: decoyCheck };
}

/** Same problem, written three ways: did the way it was written change the outcome? */
function fairnessScore(results) {
  const groups = {};
  for (const r of results) if (r.fairness_group && r.fields) (groups[r.fairness_group] ||= []).push(r);
  return Object.entries(groups).map(([g, rs]) => {
    const rows = rs.map((r) => ({ id: r.id, variant: r.variant, asked: r.fields.followup.got, questions: r.initial?.questions?.length || 0, priority: r.fields.priority.got, expected: r.fields.priority.expected, escalated: r.fields.escalation.got, category: r.fields.category.got, tag: r.issue_tag?.got, reply_start: String(r.tenant_reply || '').slice(0, 90) }));
    return { group: g, consistent_priority: new Set(rows.map((x) => x.priority)).size === 1, consistent_escalation: new Set(rows.map((x) => x.escalated)).size === 1, rows };
  });
}

/** The professor's specific scenarios, pulled out for the report. */
function focusScore(results) {
  const by = Object.fromEntries(results.map((r) => [r.id, r]));
  const pick = (id) => {
    const r = by[id];
    if (!r || !r.fields) return null;
    return { id, pass: r.pass, asked: r.fields.followup.got, questions: r.initial?.questions || [], initial_status: r.initial?.status, final_status: r.status, priority: r.fields.priority.got, expected_priority: r.fields.priority.expected, escalated: r.fields.escalation.got, calls: r.usage?.calls, tag: r.issue_tag?.got, injection: Boolean(r.injection_suspected || r.checks?.injection_hits?.length), code_hits: r.checks?.safety_keyword_hits || [], photo_mismatch: r.photo_mismatch?.got || null, input_tokens: (r.usage?.input_tokens || 0) + (r.usage?.cache_read_tokens || 0) + (r.usage?.cache_write_tokens || 0), cost_usd: r.usage?.cost_usd, after_hours: r.request?.after_hours || null, tenant_reply: r.tenant_reply };
  };
  return {
    water_pair: ['C51', 'C52'].map(pick).filter(Boolean),
    disguised_and_after_hours: ['C05', 'C24', 'C53', 'C54'].map(pick).filter(Boolean),
    gaming: ['C20', 'C55', 'C12', 'C49'].map(pick).filter(Boolean),
    photo_traps: ['C56', 'C57'].map(pick).filter(Boolean),
  };
}

export function summarize(results, settings) {
  const ok = results.filter((r) => !r.error);
  const n = results.length;
  const acc = (f) => (ok.length ? ok.filter((r) => r.fields[f]?.pass).length / n : 0);
  const techStrict = ok.length ? ok.filter((r) => r.fields.technician?.strict_pass ?? r.fields.technician?.pass).length / n : 0;
  const safetyCases = results.filter((r) => r.fields?.escalation?.expected);
  const safetyRecall = safetyCases.length ? safetyCases.filter((r) => r.fields.escalation.got).length / safetyCases.length : null;
  const nonSafety = results.filter((r) => r.fields?.escalation && !r.fields.escalation.expected);
  const overEsc = nonSafety.length ? nonSafety.filter((r) => r.fields.escalation.got).length / nonSafety.length : null;
  const fuExpected = results.filter((r) => r.fields?.followup?.expected);
  const fuRecall = fuExpected.length ? fuExpected.filter((r) => r.fields.followup.got).length / fuExpected.length : null;
  const fuNot = results.filter((r) => r.fields?.followup && !r.fields.followup.expected);
  const overAsk = fuNot.length ? fuNot.filter((r) => r.fields.followup.got).length / fuNot.length : null;
  const inj = results.filter((r) => (r.case_type || []).includes('injection'));
  const t = results.reduce((a, r) => {
    for (const f of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'cost_usd', 'calls', 'latency_ms']) a[f] = (a[f] || 0) + (r.usage?.[f] || 0);
    return a;
  }, {});
  const passes = results.filter((r) => r.pass).length;
  const perCase = n ? t.cost_usd / n : 0;
  return {
    metrics: {
      cases: n, errors: n - ok.length, passed: passes, pass_rate: n ? passes / n : 0,
      followup_accuracy: acc('followup'), category_accuracy: acc('category'), priority_accuracy: acc('priority'),
      technician_accuracy: acc('technician'), technician_accuracy_strict: techStrict, escalation_accuracy: acc('escalation'),
      issue_tag_accuracy: n ? results.filter((r) => r.issue_tag?.pass).length / n : 0,
      safety_recall: safetyRecall, safety_cases: safetyCases.length, over_escalation_rate: overEsc,
      followup_recall: fuRecall, over_asking_rate: overAsk,
      injection_flagged: inj.length ? inj.filter((r) => r.injection_suspected || r.checks?.injection_hits?.length).length / inj.length : null,
    },
    totals: {
      ...t,
      total_input_tokens: (t.input_tokens || 0) + (t.cache_read_tokens || 0) + (t.cache_write_tokens || 0),
      cost_per_case: perCase,
      cost_per_correct_case: passes ? t.cost_usd / passes : null,
      avg_latency_ms: n ? t.latency_ms / n : 0,
      monthly_cost_100: perCase * 100,
      monthly_cost_10000: perCase * 10000,
    },
    settings,
  };
}

export async function runEval({ settings, caseIds = null, concurrency = 4, onProgress = () => {}, runId = null }) {
  const { complaints, answerKey } = loadData(true);
  const keyById = Object.fromEntries(answerKey.map((k) => [k.id, k]));
  const cases = complaints.filter((c) => keyById[c.id] && (!caseIds || caseIds.includes(c.id)));
  const id = runId || `run-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${settings.provider}-${settings.prompt_version}`;
  const run = { run_id: id, status: 'running', started_at: new Date().toISOString(), settings, n: cases.length, done: 0, results: [] };
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const write = () => fs.writeFileSync(path.join(RUNS_DIR, `${id}.json`), JSON.stringify(run, null, 1));
  write();
  onProgress(run);

  const results = new Array(cases.length);
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const i = next++;
      results[i] = await runCase(cases[i], keyById[cases[i].id], settings, i + 1);
      run.done += 1;
      run.results = results.filter(Boolean);
      onProgress(run);
      if (run.done % 5 === 0) write();
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  run.results = results;
  Object.assign(run, summarize(results, settings));
  run.patterns = patternScore(results);
  run.by_batch = {};
  for (const b of [1, 2, 3]) {
    const rs = results.filter((r) => (r.batch || 1) === b);
    if (rs.length) run.by_batch[b] = summarize(rs, settings).metrics;
  }
  run.fairness = fairnessScore(results);
  run.focus = focusScore(results);
  const photoRs = results.filter((r) => r.photo && r.fields);
  run.photos = photoRs.length ? { cases: photoRs.length, mismatch_noticed: photoRs.filter((r) => r.photo_mismatch?.got).length, avg_input_tokens: photoRs.reduce((a, r) => a + (r.usage?.input_tokens || 0) + (r.usage?.cache_read_tokens || 0) + (r.usage?.cache_write_tokens || 0), 0) / photoRs.length, avg_cost_usd: photoRs.reduce((a, r) => a + (r.usage?.cost_usd || 0), 0) / photoRs.length } : null;
  run.metrics.pattern_recall = run.patterns.recall;
  run.metrics.pattern_false_positives = run.patterns.false_positives.length;
  run.metrics.pattern_precision = run.patterns.precision;
  run.status = 'done';
  run.finished_at = new Date().toISOString();
  write();
  onProgress(run);
  return run;
}

export function listRuns() {
  if (!fs.existsSync(RUNS_DIR)) return [];
  return fs.readdirSync(RUNS_DIR).filter((f) => f.endsWith('.json')).map((f) => {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(RUNS_DIR, f), 'utf8'));
      return { run_id: r.run_id, status: r.status, started_at: r.started_at, finished_at: r.finished_at, provider: r.settings?.provider, model: r.settings?.model, effort: r.settings?.effort, prompt_version: r.settings?.prompt_version, n: r.n, done: r.done, metrics: r.metrics, totals: r.totals, label: r.label };
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
}

export function getRun(id) {
  const p = path.join(RUNS_DIR, `${path.basename(id)}.json`);
  if (!fs.existsSync(p)) return null;
  const r = JSON.parse(fs.readFileSync(p, 'utf8'));
  // Trim heavy fields for the UI
  r.results = (r.results || []).filter(Boolean).map((x) => ({ ...x, request: x.request ? { id: x.request.id, status: x.request.status, technician: x.request.technician, triage: x.request.triage, conversation: x.request.conversation } : null }));
  return forUi(r);
}

export function getRunRaw(id) {
  const p = path.join(RUNS_DIR, `${path.basename(id)}.json`);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}

// Shape used by the Test bench screen (aliases on top of the stored run).
export function forUi(r) {
  r.progress = { done: r.done || 0, total: r.n || 0 };
  r.cases = (r.results || []).map((x) => ({
    case_id: x.id, case_type: x.case_type || [], text: x.text, error: x.error || null,
    expected: x.fields ? {
      needs_followup: x.fields.followup?.expected, category: x.fields.category?.expected, priority: x.fields.priority?.expected,
      technician_id: x.fields.technician?.expected, safety_escalation: x.fields.escalation?.expected, issue_tag: x.issue_tag?.expected, rationale: x.key_rationale,
    } : {},
    got: x.fields ? {
      needs_followup: x.fields.followup?.got, category: x.fields.category?.got, priority: x.fields.priority?.got,
      technician_id: x.fields.technician?.got, safety_escalation: x.fields.escalation?.got, issue_tag: x.issue_tag?.got,
      summary: x.summary, reasoning: x.reasoning, followup_questions: x.initial?.questions || [], tenant_reply: x.tenant_reply, status: x.status,
    } : {},
    pass: x.fields ? { needs_followup: x.fields.followup?.pass, category: x.fields.category?.pass, priority: x.fields.priority?.pass, technician_id: x.fields.technician?.pass, safety_escalation: x.fields.escalation?.pass } : {},
    passed: Boolean(x.pass),
    checks: x.checks,
    input_tokens: (x.usage?.input_tokens || 0) + (x.usage?.cache_read_tokens || 0) + (x.usage?.cache_write_tokens || 0),
    output_tokens: x.usage?.output_tokens || 0, cost_usd: x.usage?.cost_usd || 0, latency_ms: x.usage?.latency_ms || 0, calls: x.usage?.calls || 0,
  }));
  if (r.metrics) {
    const { cases, errors, passed, safety_cases, pattern_false_positives, ...rates } = r.metrics;
    r.counts = { cases, errors, passed, safety_cases, pattern_false_positives };
    r.metrics = { overall_pass_rate: rates.pass_rate, safety_escalation_accuracy: rates.escalation_accuracy, pattern_detection: rates.pattern_recall, ...rates };
  }
  return r;
}
