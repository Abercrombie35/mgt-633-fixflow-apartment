// What happens when a tenant writes again on an existing request, and the manager's decision,
// "reopen", "job done" and "mark as read" actions. Shared by server.js, the browser demo and live tickets.
import { triageRequest } from './triage.js';
import { safetyScan } from './rules.js';
import { loadData } from './data.js';
import { OFFICE } from './afterhours.js';

// Every reply to a message the code did not flag ends with this, so a tenant in danger who used words the
// safety net doesn't know is still told what to do (issue #23).
export const SAFETY_LINE = `If anything is unsafe right now (a gas smell, smoke, sparks, water near electrics, or someone trapped), call 911 or our 24-hour line at ${OFFICE.emergency_line}.`;

/**
 * A tenant message on an existing request.
 * - Before the manager decides: the request is re-triaged with the whole conversation (as before).
 * - After a decision (approved, rejected or completed): the message is recorded for the manager
 *   and the work order is left alone, UNLESS the message contains hazard words (gas, smoke, sparks,
 *   flooding...). Then the request is reopened: the old decision is kept in decision_history, the
 *   request is re-triaged and goes back to the manager as an escalation. New safety information
 *   always reaches a person.
 */
export async function handleTenantMessage(r, text, { settings, ctx = {}, now }) {
  r.conversation = r.conversation || [];
  r.conversation.push({ role: 'tenant', text, at: now });
  r.last_activity = now;

  if (!r.decision) {
    const wasAnswering = r.status === 'needs_info';
    await triageRequest(r, settings, ctx);
    // Writing again on a request that is already with the manager: make sure she sees it.
    if (!wasAnswering && r.status !== 'needs_info') {
      r.new_tenant_message_after_decision = true;
      r.unread_messages = (r.unread_messages || 0) + 1;
    }
    return { action: 'retriaged' };
  }

  const hits = safetyScan(text);
  if (hits.length) {
    // triageRequest keeps a reopened request escalated and puts the reason first (src/triage.js).
    clearDecision(r, { at: now, by: 'tenant', reasons: hits.map((x) => x.label) });
    await triageRequest(r, settings, ctx);
    return { action: 'reopened', hits };
  }

  r.new_tenant_message_after_decision = true;
  r.unread_messages = (r.unread_messages || 0) + 1;
  const reply = (r.status === 'completed'
    ? 'Thanks. Your message went to the building manager, who will follow up with you about the repair.'
    : r.status === 'rejected'
      ? 'Thanks. Your message went to the building manager, who will follow up with you.'
      : 'Thanks. Your message was added to your request and the manager will see it. Your repair is still booked.') + ` ${SAFETY_LINE}`;
  r.conversation.push({ role: 'agent', text: reply, at: now });
  return { action: 'recorded' };
}

// Move the decision into decision_history and mark the request reopened. The work order goes back to a
// draft when the request is re-triaged: nothing stays dispatched without a new approval.
function clearDecision(r, reopened) {
  r.decision_history = [...(r.decision_history || []), { ...r.decision, status: r.status, work_order_status: r.work_order?.status || null }];
  delete r.decision;
  r.new_tenant_message_after_decision = false;
  r.reopened = { ...reopened, from_status: r.status };
}

export const REOPENED_BY_MANAGER = 'The building manager has reopened your request and will be in touch.';

/**
 * The manager reopens an approved, rejected or completed request, e.g. after reading a tenant message the
 * keyword safety check missed (issue #24). A note is required. Same steps as a tenant's hazard reopen: the
 * old decision is kept, the request is re-triaged and goes back under "Needs you now" as an escalation.
 * Shared by the server, the browser demo and the live tickets function. Returns null, or { code, error }.
 */
export async function reopenRequest(r, { note, now, settings, ctx = {} }) {
  if (!r.decision) return { code: 409, error: 'This request is already open.' };
  const why = String(note || '').trim().slice(0, 2000);
  if (!why) return { code: 400, error: 'Reopening needs a note explaining why.' };
  clearDecision(r, { at: now, by: 'manager', note: why, reasons: [why] });
  markRead(r);
  r.last_activity = now; // technician availability and after-hours count from now, not from the first report
  r.conversation = [...(r.conversation || []), { role: 'manager', text: REOPENED_BY_MANAGER, at: now }];
  await triageRequest(r, settings, ctx);
  return null;
}

/** Manager marks an approved job as done. Returns an error string, or null. */
export function completeRequest(r, { note, now }) {
  if (r.status !== 'approved') return 'Only an approved work order can be marked done.';
  r.status = 'completed';
  r.completed_at = now;
  if (r.work_order) r.work_order = { ...r.work_order, status: 'completed' };
  r.conversation = r.conversation || [];
  r.conversation.push({ role: 'manager', text: note ? `Job done. ${note}` : 'Job done. Thanks for your patience. If anything is still wrong, reply here.', at: now });
  return null;
}

/** Manager has read the tenant's latest messages. */
export function markRead(r) {
  r.new_tenant_message_after_decision = false;
  r.unread_messages = 0;
}

const RANK = { P1: 1, P2: 2, P3: 3, P4: 4 };

/**
 * Manager approves or rejects the draft work order (with optional edits). Shared by the server, the
 * browser demo and the live tickets function. Returns null, or { code, error } to send back.
 * Nothing is dispatched before this: work orders stay drafts until the manager approves.
 */
export function applyDecision(r, body = {}, now) {
  const fail = (code, error) => ({ code, error });
  if (!['approve', 'reject'].includes(body.action)) return fail(400, 'action must be approve or reject');
  if (!r.work_order) return fail(400, 'This request has no work order yet (waiting on tenant info).');
  if (r.decision) return fail(409, `Already ${r.decision.action === 'approve' ? 'approved' : 'rejected'}.`);
  if (body.action === 'reject' && r.triage?.priority === 'P1' && !String(body.note || '').trim()) return fail(400, 'Rejecting an emergency needs a note explaining why.');
  const edits = body.work_order || {};
  if (edits.priority !== undefined && !['P1', 'P2', 'P3', 'P4'].includes(edits.priority)) return fail(400, 'Priority must be P1–P4.');
  // Lowering an emergency needs a reason, like rejecting one (issue #27). The page always sends the
  // priority, so compare it with the more urgent of the triage and the draft, and ignore an unchanged one.
  const before = [r.triage?.priority, r.work_order?.priority].filter((p) => RANK[p]).sort((a, b) => RANK[a] - RANK[b])[0] || null;
  const changed = body.action === 'approve' && edits.priority !== undefined && before && edits.priority !== before;
  const lowered = changed && RANK[edits.priority] > RANK[before];
  const emergency = before === 'P1' || Boolean(r.triage?.safety_critical);
  if (lowered && emergency && !String(body.note || '').trim()) return fail(400, `Lowering an emergency from ${before} to ${edits.priority} needs a note explaining why.`);
  if (edits.due_by !== undefined && Number.isNaN(Date.parse(edits.due_by))) return fail(400, 'due_by must be a date and time.');
  const techId = body.technician_id || edits.technician_id;
  if (techId) {
    const t = loadData().techIndex[techId];
    if (!t) return fail(400, 'Unknown technician');
    const cat = r.work_order.category;
    if (!(t.primary_skills || []).includes(cat) && !(t.secondary_skills || []).includes(cat)) return fail(400, `${t.name} is not qualified for ${cat} work.`);
  }
  r.work_order = { ...r.work_order };
  for (const k of ['title', 'description', 'priority', 'due_by', 'access_notes']) if (edits[k] !== undefined) r.work_order[k] = String(edits[k]).slice(0, 4000);
  if (techId) r.work_order.technician_id = techId;
  r.work_order.status = body.action === 'approve' ? 'approved' : 'rejected';
  r.status = body.action === 'approve' ? 'approved' : 'rejected';
  r.decision = { action: body.action, note: String(body.note || ''), at: now, by: 'manager', edited: Object.keys(edits).length > 0 || Boolean(techId) };
  // The triage priority stays as the record of what the system decided; the manager's change sits next to it.
  if (changed) r.decision.priority_change = { from: before, to: edits.priority };
  if (body.note) r.conversation = [...(r.conversation || []), { role: 'manager', text: String(body.note), at: now }];
  return null;
}
