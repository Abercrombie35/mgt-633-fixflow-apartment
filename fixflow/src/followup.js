// What happens when a tenant writes again on an existing request, and the manager's
// "job done" / "mark as read" actions. Shared by server.js and the browser demo.
import { triageRequest } from './triage.js';
import { safetyScan } from './rules.js';

/**
 * A tenant message on an existing request.
 * - Before the manager decides: the request is re-triaged with the whole conversation (as before).
 * - After a decision (approved, rejected or completed): the message is recorded for the manager
 *   and the work order is left alone, UNLESS the message contains hazard words (gas, smoke, sparks,
 *   flooding...). Then the request is reopened: the old decision is kept in decision_history, the
 *   request is re-triaged and goes back to the manager as an escalation. New safety information
 *   always reaches a person.
 */
export async function handleTenantMessage(request, text, options) {
  const updated = { ...request, conversation: [...(request.conversation || [])] };
  const result = await processTenantMessage(updated, text, options);
  if (result.action === 'reopened') {
    delete request.decision;
    delete request.completed_at;
  }
  Object.assign(request, updated);
  return result;
}

async function processTenantMessage(r, text, { settings, ctx = {}, now }) {
  r.conversation.push({ role: 'tenant', text, at: now });
  r.last_activity = now;

  if (!r.decision) {
    await triageRequest(r, settings, ctx);
    return { action: 'retriaged' };
  }

  const hits = safetyScan(text);
  if (hits.length) {
    r.decision_history = [...(r.decision_history || []), { ...r.decision, status: r.status, work_order_status: r.work_order?.status || null }];
    delete r.decision;
    delete r.completed_at;
    r.new_tenant_message_after_decision = false;
    r.unread_messages = 0;
    r.reopened = { at: now, reasons: hits.map((x) => x.label), from_status: r.status };
    await triageRequest(r, settings, ctx);
    r.status = 'escalated';
    r.checks = r.checks || {};
    r.checks.escalation_reasons = [`Reopened: tenant reported ${hits.map((x) => x.label.toLowerCase()).join(', ')} after the ${r.reopened.from_status === 'completed' ? 'job was done' : 'decision'}`, ...(r.checks.escalation_reasons || [])];
    return { action: 'reopened', hits };
  }

  r.new_tenant_message_after_decision = true;
  r.unread_messages = (r.unread_messages || 0) + 1;
  const reply = r.status === 'completed'
    ? 'Thanks. Your message went to the building manager. If the problem is back, they will reopen the job and let you know.'
    : r.status === 'rejected'
      ? 'Thanks. Your message went to the building manager, who will follow up with you.'
      : 'Thanks. Your message was added to your request and the manager will see it. Your repair is still booked.';
  r.conversation.push({ role: 'agent', text: reply, at: now });
  return { action: 'recorded' };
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
