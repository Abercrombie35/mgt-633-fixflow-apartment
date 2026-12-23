// The triage pipeline:
//   code pre-checks -> model (or baseline) -> schema/taxonomy validation -> code-enforced rules
//   -> code picks technician -> code drafts work order (manager must approve)
import { loadData, unitInfo, unitHistory, addHours } from './data.js';
import { callModel } from './llm.js';
import { systemPrompt, userPrompt, outputSchema } from './prompt.js';
import { enforce, safetyInstructions, isEmergency, strip911 } from './rules.js';
import { recommendTechnician } from './technicians.js';
import { afterHoursPlan } from './afterhours.js';
import { workOrderHistory } from './history.js';

export const DEFAULT_SETTINGS = {
  provider: process.env.FIXFLOW_PROVIDER || (process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'claude-cli'),
  model: process.env.FIXFLOW_MODEL || 'claude-opus-5-5',
  effort: process.env.FIXFLOW_EFFORT || 'low',
  prompt_version: 'v2',
};

function validateShape(o) {
  const need = ['needs_followup', 'category', 'issue_tag', 'priority', 'summary', 'tenant_reply'];
  for (const k of need) if (o?.[k] === undefined) throw new Error(`Model output missing "${k}"`);
  return {
    needs_followup: Boolean(o.needs_followup),
    followup_questions: Array.isArray(o.followup_questions) ? o.followup_questions.slice(0, 3).map(String) : [],
    category: String(o.category),
    issue_tag: String(o.issue_tag),
    secondary_tags: Array.isArray(o.secondary_tags) ? o.secondary_tags.map(String) : [],
    priority: String(o.priority).toUpperCase(),
    guideline_ref: String(o.guideline_ref || ''),
    safety_critical: Boolean(o.safety_critical),
    safety_reasons: Array.isArray(o.safety_reasons) ? o.safety_reasons.map(String) : [],
    confidence: Math.max(0, Math.min(1, Number(o.confidence ?? 0.5))),
    summary: String(o.summary || ''),
    reasoning: String(o.reasoning || ''),
    tenant_reply: String(o.tenant_reply || ''),
    injection_suspected: Boolean(o.injection_suspected),
    photo_mismatch: String(o.photo_mismatch || '').trim(),
    reply_language: String(o.reply_language || 'en').trim().toLowerCase().slice(0, 5) || 'en',
  };
}

const MAX_ROUNDS = 2;

// Keep replies phone-sized even if the model writes too much: drop any questions it put in the
// reply (the app lists them separately) and keep at most `max` sentences.
export function tidyReply(text, { hasQuestions = false, max = 2 } = {}) {
  let t = String(text || '').trim();
  if (!t) return t;
  const parts = t.match(/[^.!?。！？]+[.!?。！？]*[\s]*/g) || [t];
  let kept = parts.map((x) => x.trim()).filter(Boolean);
  if (hasQuestions) kept = kept.filter((x) => !/[?？]\s*$/.test(x) && !/\(\d\)|please tell us:|to help us/i.test(x));
  if (!kept.length) kept = [parts[0].trim()];
  return kept.slice(0, max).join(' ');
}

function stoppedAskingReply(status, lang = 'en') {
  if (status === 'escalated') {
    return 'Thank you, that is enough detail. We have sent your request to the building manager, who will contact you directly. You do not need to send anything else.';
  }
  return 'Thank you, that is enough detail. Your request is with the building manager to approve and schedule, and you will see updates here.';
}

function parseDataUrl(u) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/.exec(u || '');
  return m ? { media_type: m[1], data: m[2] } : null;
}

export function reopenReason(o = {}) {
  const after = o.from_status === 'completed' ? 'job was done' : 'decision';
  if (o.by === 'manager') return `Reopened by the manager after the ${after}: ${o.note || 'no reason given'}`;
  return `Reopened: tenant reported ${(o.reasons || []).map((x) => String(x).toLowerCase()).join(', ')} after the ${after}`;
}

/** Run (or re-run) triage on a request object. Mutates and returns it. */
export async function triageRequest(req, settings = DEFAULT_SETTINGS, ctx = {}) {
  const { tagIndex } = loadData();
  const unit = unitInfo(req.unit);
  const history = unitHistory(req.unit, 10);
  const version = settings.prompt_version || 'v2';
  const system = systemPrompt(version);
  const user = userPrompt(req, { version, history, unit });
  const schema = outputSchema();
  const images = (ctx.images || []).map(parseDataUrl).filter(Boolean);

  const tenantText = (req.conversation || []).filter((m) => m.role === 'tenant').map((m) => m.text).join('\n') || req.text;
  const round = Math.max(0, (req.conversation || []).filter((m) => m.role === 'tenant').length - 1);

  let res;
  let attempts = 0;
  const totals = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0, latency_ms: 0 };
  let lastErr = null;
  let triageRaw = null;
  while (attempts < 2 && !triageRaw) {
    attempts++;
    try {
      res = await callModel({ provider: settings.provider, model: settings.model, effort: settings.effort, system, user, schema, images, request: req });
      for (const k of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']) totals[k] += res.usage[k] || 0;
      totals.cost_usd += res.cost_usd || 0;
      totals.latency_ms += res.latency_ms || 0;
      if (res.models_used?.length) totals.models_used = [...new Set([...(totals.models_used || []), ...res.models_used])];
      if (res.usage.estimated) { totals.estimated = true; totals.cost_usd = null; }
      triageRaw = validateShape(res.output);
    } catch (e) {
      lastErr = e;
    }
  }

  let enforced;
  if (!triageRaw) {
    // Model failed twice: escalate to the manager rather than guess.
    enforced = enforce({
      needs_followup: false, followup_questions: [], category: 'other', issue_tag: 'other', secondary_tags: [], priority: 'P2',
      guideline_ref: '', safety_critical: false, safety_reasons: [], confidence: 0, summary: 'Automatic triage failed — needs manual review',
      reasoning: `The AI step failed: ${lastErr?.message || 'unknown error'}`, tenant_reply: 'Thanks, we received your request. The manager will review it personally.', injection_suspected: false,
    }, { tenantText, round });
    enforced.checks.escalation_reasons.push(`AI step failed: ${lastErr?.message || 'unknown error'}`);
    enforced.status = 'escalated';
  } else {
    // Never ask the same question twice, and never leave a tenant waiting with no question.
    // If the model has nothing new to ask after the tenant answered, stop asking and hand it to the manager.
    let effRound = round;
    if (triageRaw.needs_followup) {
      const norm = (q) => String(q).toLowerCase().replace(/[^a-z0-9\u00c0-\uffff]+/g, ' ').trim();
      const asked = new Set((req.conversation || []).filter((m) => m.role === 'agent').flatMap((m) => String(m.text).split('\n')).map((l) => norm(l.replace(/^\s*\d+\.\s*/, ''))));
      triageRaw.followup_questions = triageRaw.followup_questions.filter((q) => !asked.has(norm(q)));
      if (!triageRaw.followup_questions.length) {
        if (round >= 1) effRound = MAX_ROUNDS;
        else triageRaw.followup_questions = ['Where exactly is the problem (which room and which fixture), and how bad is it?', 'When did it start, and is it still happening?'];
      }
    }
    enforced = enforce(triageRaw, { tenantText: `${tenantText}\n${req.tenant_name || ''}`, round: effRound, maxRounds: MAX_ROUNDS, submittedAt: req.submitted_at });
    // The model wrote its reply expecting to ask more. If code stopped the questions, the reply must say what happens now.
    if (triageRaw.needs_followup && enforced.status !== 'needs_info') enforced.triage.tenant_reply = stoppedAskingReply(enforced.status, triageRaw.reply_language);
  }
  const { triage, checks } = enforced;
  let { status } = enforced;
  // Reopened after a decision (by a tenant's hazard words or by the manager, src/followup.js) and not decided
  // again yet: it stays with the manager under "Needs you now", whatever a later re-triage says (issue #24).
  // This also holds when the tenant writes again or the GitHub Action re-triages a live ticket with Claude.
  if (req.reopened && !req.decision) {
    status = 'escalated';
    checks.escalation_reasons = [reopenReason(req.reopened), ...checks.escalation_reasons];
  }

  triage.tenant_reply = tidyReply(triage.tenant_reply, { hasQuestions: triage.needs_followup && triage.followup_questions.length > 0, max: triage.safety_critical && triage.reply_language && !triage.reply_language.startsWith('en') ? 4 : 2 });
  triage.followup_questions = (triage.followup_questions || []).slice(0, 3);
  // 911 only for real emergencies (code decides, not the model's wording).
  const emergency = isEmergency(triage.issue_tag, checks.safety_rule_ids);
  triage.emergency = emergency;
  if (!emergency) triage.tenant_reply = strip911(triage.tenant_reply) || triage.tenant_reply;
  // Code-templated safety steps always go out (English). If the tenant wrote in another language, their
  // own-language reply (which carries the same steps) comes first, so they are not handed English first.
  const english = !triage.reply_language || triage.reply_language.startsWith('en');
  if (triage.safety_critical) {
    const steps = safetyInstructions(triage.issue_tag, checks.safety_rule_ids);
    triage.tenant_reply = english
      ? `${steps}${triage.tenant_reply ? `\n\n${triage.tenant_reply}` : ''}`
      : `${triage.tenant_reply ? `${triage.tenant_reply}\n\n` : ''}In English: ${steps}`;
  }

  // Code picks technician (even for escalations, so the manager has a ready recommendation).
  // Availability counts from the latest tenant message: a hazard reported at 2 am on an older request
  // needs someone who can come at 2 am, not someone who was on shift when it was first reported.
  const at = req.last_activity || req.submitted_at;
  const technician = recommendTechnician({ category: triage.category, issue_tag: triage.issue_tag, priority: triage.priority, submitted_at: at }, ctx.loadAdjust);

  // Coverage check (code): is a qualified tech actually available inside the response window?
  const pdef = loadData().priorityIndex[triage.priority];
  const windowH = pdef?.respond_within_hours ?? pdef?.correct_within_hours;
  if (technician && windowH && (triage.priority === 'P1' || triage.priority === 'P2')) {
    const waitH = technician.available_at ? (Date.parse(technician.available_at) - Date.parse(at)) / 3600e3 : Infinity;
    if (waitH > windowH) {
      technician.coverage_gap = `No qualified on-call technician within ${windowH} h (earliest: ${technician.available_at || 'none this week'}). Call an outside emergency contractor${triage.category === 'gas' ? ' and the gas utility' : ''}.`;
      if (triage.priority === 'P1') {
        checks.escalation_reasons.push(`Coverage gap: ${technician.coverage_gap}`);
      }
    }
  }

  if (triage.photo_mismatch && (ctx.images?.length || req.photos?.length)) {
    checks.photo_mismatch = triage.photo_mismatch;
  } else triage.photo_mismatch = '';

  // After hours (code): a person is phoned now, and the tenant is told who is coming and who to call.
  const after = status === 'escalated' && (triage.safety_critical || triage.priority === 'P1') ? afterHoursPlan({ at, technician, triage, emergency }) : null;
  if (after) triage.tenant_reply = `${triage.tenant_reply}\n\n${english ? '' : 'In English: '}${after.tenant_line}`;

  const p = loadData().priorityIndex[triage.priority];
  const due = p ? addHours(req.submitted_at, p.correct_within_hours) : null;
  const tagLabel = tagIndex[triage.issue_tag]?.label || triage.issue_tag;
  const prevWo = req.work_order;
  const pastRepairs = workOrderHistory(req.unit, triage, req.submitted_at); // related repairs in this unit, for the technician
  const work_order = status === 'needs_info' ? null : {
    number: prevWo?.number || `WO-26-${String(req.id).replace(/\D/g, '')}`,
    title: `${tagLabel} — Unit ${req.unit}`,
    description: `${triage.summary}\n\nTenant reported: "${tenantText.slice(0, 600)}"${triage.secondary_tags.length ? `\n\nAlso mentioned: ${triage.secondary_tags.map((t) => tagIndex[t]?.label || t).join(', ')}` : ''}${pastRepairs.note ? `\n\n${pastRepairs.note}` : ''}`,
    related_history: pastRepairs.ids,
    category: triage.category,
    issue_tag: triage.issue_tag,
    priority: triage.priority,
    due_by: due,
    technician_id: technician?.id || null,
    access_notes: unit?.household_notes ? `Household: ${unit.household_notes}. Call tenant before entry.` : 'Call tenant before entry; 24-hour notice unless emergency.',
    status: 'draft',
  };

  const conversation = req.conversation || [];
  const agentMsg = triage.needs_followup && triage.followup_questions.length
    ? [triage.tenant_reply, ...triage.followup_questions.map((q, i) => `${i + 1}. ${q}`)].filter(Boolean).join('\n')
    : triage.tenant_reply;
  conversation.push({ role: 'agent', text: agentMsg, at: req.last_activity || req.submitted_at });

  Object.assign(req, {
    floor: unit?.floor, stack: unit?.stack, wing: unit?.wing, tenant_phone: unit?.tenant_phone || null,
    conversation,
    status,
    triage,
    checks,
    technician,
    work_order,
    history,
    after_hours: after,
    llm: {
      provider: settings.provider, model: res?.model || settings.model, effort: settings.effort, prompt_version: version,
      ...totals, calls: (req.llm?.calls || 0) + attempts,
      cumulative_cost_usd: (req.llm?.cumulative_cost_usd || 0) + totals.cost_usd,
      cumulative_input_tokens: (req.llm?.cumulative_input_tokens || 0) + totals.input_tokens + totals.cache_read_tokens + totals.cache_write_tokens,
      cumulative_output_tokens: (req.llm?.cumulative_output_tokens || 0) + totals.output_tokens,
      prompt_sent: { system, user }, raw_output: res?.raw || String(lastErr?.message || ''),
    },
  });
  return req;
}
