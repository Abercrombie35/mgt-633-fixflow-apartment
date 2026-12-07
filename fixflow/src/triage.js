// The triage pipeline:
//   code pre-checks -> model (or baseline) -> schema/taxonomy validation -> code-enforced rules
//   -> code picks technician -> code drafts work order (manager must approve)
import { loadData, unitInfo, unitHistory, addHours } from './data.js';
import { callModel } from './llm.js';
import { systemPrompt, userPrompt, outputSchema } from './prompt.js';
import { enforce, safetyInstructions } from './rules.js';
import { recommendTechnician } from './technicians.js';
import { afterHoursPlan } from './afterhours.js';
import { rulesTriage } from './baseline.js';

export const DEFAULT_SETTINGS = {
  provider: process.env.FIXFLOW_PROVIDER || (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? 'anthropic' : 'claude-cli'),
  model: process.env.FIXFLOW_MODEL || 'claude-opus-5-5',
  effort: process.env.FIXFLOW_EFFORT || 'low',
  prompt_version: 'v2',
};

function validateShape(o) {
  for (const k of ['needs_followup', 'safety_critical', 'injection_suspected']) {
    if (typeof o?.[k] !== 'boolean') throw new Error(`Model output needs a boolean "${k}"`);
  }
  for (const k of ['category', 'issue_tag', 'priority', 'summary', 'tenant_reply']) {
    if (typeof o[k] !== 'string' || !o[k].trim()) throw new Error(`Model output needs text for "${k}"`);
  }
  if (!Number.isFinite(o.confidence) || o.confidence < 0 || o.confidence > 1) throw new Error('Model output needs a confidence from 0 to 1');
  const questions = stringList(o.followup_questions, 3, 500);
  if (o.needs_followup && !questions.length) throw new Error('Model asked for follow-up without a question');
  return {
    needs_followup: o.needs_followup,
    followup_questions: o.needs_followup ? questions : [],
    category: o.category.trim(),
    issue_tag: o.issue_tag.trim(),
    secondary_tags: stringList(o.secondary_tags, 10, 80),
    priority: o.priority.trim().toUpperCase(),
    guideline_ref: String(o.guideline_ref || ''),
    safety_critical: o.safety_critical,
    safety_reasons: stringList(o.safety_reasons, 10, 500),
    confidence: o.confidence,
    summary: String(o.summary || ''),
    reasoning: String(o.reasoning || ''),
    tenant_reply: String(o.tenant_reply || ''),
    injection_suspected: o.injection_suspected,
    photo_mismatch: typeof o.photo_mismatch === 'string' ? o.photo_mismatch.trim().slice(0, 1000) : '',
    reply_language: String(o.reply_language || 'en').trim().toLowerCase().slice(0, 5) || 'en',
  };
}

function stringList(value, limit, maxLength) {
  if (!Array.isArray(value)) return [];
  const strings = value.filter((item) => typeof item === 'string').map((item) => item.trim().slice(0, maxLength)).filter(Boolean);
  return [...new Set(strings)].slice(0, limit);
}

function parseDataUrl(u) {
  const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,([a-zA-Z0-9+/=]+)$/.exec(u || '');
  return m ? { media_type: m[1], data: m[2] } : null;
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
  let triageRaw = null;
  while (attempts < 2 && !triageRaw) {
    attempts++;
    try {
      res = await callModel({ provider: settings.provider, model: settings.model, effort: settings.effort, system, user, schema, images, request: req });
      for (const k of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']) totals[k] += res.usage[k] || 0;
      if (totals.cost_usd !== null) totals.cost_usd = res.cost_usd == null ? null : totals.cost_usd + res.cost_usd;
      totals.latency_ms += res.latency_ms || 0;
      if (res.usage.estimated) { totals.estimated = true; totals.cost_usd = null; }
      triageRaw = validateShape(res.output);
    } catch { /* Retry an unavailable model or malformed result once. */ }
  }

  const photosAttached = req.photos?.length || 0;
  const imagesSent = triageRaw && settings.provider !== 'rules' ? res.images_sent ?? images.length : 0;
  const priorMismatch = req.checks?.photo_mismatch;
  const keptPhotoHazard = Boolean(photosAttached && priorMismatch && req.triage?.priority === 'P1');
  const candidate = triageRaw || {
    ...rulesTriage(req), needs_followup: false, followup_questions: [], confidence: 0,
    summary: 'Automatic triage unavailable. Manager review needed.',
    reasoning: 'The model did not return a valid result after two attempts. The built-in rules checked the report.',
    tenant_reply: 'Thanks, we received your request. The manager will review it personally.',
  };
  if (keptPhotoHazard && candidate.priority !== 'P1' && !candidate.safety_critical) {
    Object.assign(candidate, { category: req.triage.category, issue_tag: req.triage.issue_tag, priority: 'P1', safety_critical: true,
      safety_reasons: [...candidate.safety_reasons, 'An earlier review flagged a possible hazard in an attached photo. Manager confirmation is needed.'] });
  }
  const enforced = enforce(candidate, { tenantText, tenantName: req.tenant_name, round, submittedAt: req.submitted_at });
  if (!triageRaw) {
    enforced.checks.model_failed = true;
    enforced.checks.escalation_reasons.push('AI triage unavailable or invalid after two attempts. Review manually.');
    enforced.status = 'escalated';
  }
  const { triage, checks, status } = enforced;

  // Code-templated safety steps always go out (English). If the tenant wrote in another language, their
  // own-language reply (which carries the same steps) comes first, so they are not handed English first.
  const english = !triage.reply_language || triage.reply_language.startsWith('en');
  if (triage.safety_critical) {
    const steps = safetyInstructions(triage.issue_tag, checks.safety_rule_ids);
    triage.tenant_reply = english
      ? steps
      : `${triage.tenant_reply ? `${triage.tenant_reply}\n\n` : ''}In English: ${steps}`;
  }

  // Code picks technician (even for escalations, so the manager has a ready recommendation)
  const technician = recommendTechnician({ category: triage.category, issue_tag: triage.issue_tag, priority: triage.priority, submitted_at: req.submitted_at }, ctx.loadAdjust);

  // Coverage check (code): is a qualified tech actually available inside the response window?
  const pdef = loadData().priorityIndex[triage.priority];
  const windowH = pdef?.respond_within_hours ?? pdef?.correct_within_hours;
  if (technician && windowH && (triage.priority === 'P1' || triage.priority === 'P2')) {
    const waitH = technician.available_at ? (Date.parse(technician.available_at) - Date.parse(req.submitted_at)) / 3600e3 : Infinity;
    if (waitH > windowH) {
      technician.coverage_gap = `No qualified on-call technician within ${windowH} h (earliest: ${technician.available_at || 'none this week'}). Call an outside emergency contractor${triage.category === 'gas' ? ' and the gas utility' : ''}.`;
      if (triage.priority === 'P1') {
        checks.escalation_reasons.push(`Coverage gap: ${technician.coverage_gap}`);
      }
    }
  }

  if (photosAttached) checks.photo_review = { attached: photosAttached, images_sent: imagesSent };
  triage.photo_mismatch = (imagesSent && triage.photo_mismatch) || (photosAttached && priorMismatch) || '';
  if (triage.photo_mismatch) checks.photo_mismatch = triage.photo_mismatch;

  // After hours (code): a person is phoned now, and the tenant is told who is coming and who to call.
  const after = status === 'escalated' && (triage.safety_critical || triage.priority === 'P1') ? afterHoursPlan({ at: req.last_activity || req.submitted_at, technician, triage }) : null;
  if (after) triage.tenant_reply = `${triage.tenant_reply}\n\n${english ? '' : 'In English: '}${after.tenant_line}`;

  const p = loadData().priorityIndex[triage.priority];
  const due = p ? addHours(req.submitted_at, p.correct_within_hours) : null;
  const tagLabel = tagIndex[triage.issue_tag]?.label || triage.issue_tag;
  const prevWo = req.work_order;
  const work_order = status === 'needs_info' ? null : {
    number: prevWo?.number || `WO-26-${String(req.id).replace(/\D/g, '')}`,
    title: `${tagLabel} — Unit ${req.unit}`,
    description: `${triage.summary}\n\nTenant reported: "${tenantText.slice(0, 600)}"${triage.secondary_tags.length ? `\n\nAlso mentioned: ${triage.secondary_tags.map((t) => tagIndex[t]?.label || t).join(', ')}` : ''}`,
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
      cumulative_cost_usd: totals.cost_usd === null || req.llm?.cumulative_cost_usd === null ? null : (req.llm?.cumulative_cost_usd || 0) + totals.cost_usd,
      cumulative_input_tokens: (req.llm?.cumulative_input_tokens || 0) + totals.input_tokens + totals.cache_read_tokens + totals.cache_write_tokens,
      cumulative_output_tokens: (req.llm?.cumulative_output_tokens || 0) + totals.output_tokens,
      prompt_sent: { system, user }, raw_output: triageRaw ? res.raw : '',
    },
  });
  return req;
}
