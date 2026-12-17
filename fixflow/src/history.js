// The unit's past repairs that relate to a new problem, written into the draft work order so the
// technician sees them on the job. Decided by CODE, not the AI: same issue, same problem group
// (src/patterns.js) or same category.
import { unitHistory } from './data.js';
import { groupOf } from './patterns.js';

const DAY = 86400e3;
export const REPEAT_WINDOW_DAYS = 180; // same window as the repeat-unit alert in src/patterns.js
export const MAX_LISTED = 3;

/** Related past repairs in this unit, newest first. */
export function relatedHistory(unit, { category, issue_tag } = {}) {
  const group = groupOf(issue_tag);
  return unitHistory(unit, Infinity).filter((h) => h.issue_tag === issue_tag || h.category === category || (group && groupOf(h.issue_tag) === group));
}

/** The work-order text for those repairs ('' when there are none). */
export function historyNote(related, atIso) {
  if (!related.length) return '';
  const at = Date.parse(atIso);
  const recent = related.filter((h) => at - Date.parse(`${h.date}T12:00:00-05:00`) <= REPEAT_WINDOW_DAYS * DAY).length;
  const head = recent >= 2
    ? `Repeat problem: ${recent} related repairs in this unit in the last 6 months. Newest first:`
    : 'Related past repairs in this unit, newest first:';
  const lines = related.slice(0, MAX_LISTED).map((h) => `- ${h.date}: ${h.summary}${h.resolution ? ` Fixed: ${String(h.resolution).replace(/\.$/, '')}.` : ''} (${h.id})`);
  if (related.length > MAX_LISTED) lines.push(`- …and ${related.length - MAX_LISTED} older (see the unit's repair history).`);
  return [head, ...lines].join('\n');
}

/** The history part of a draft work order: the text to append and the record ids it lists. */
export function workOrderHistory(unit, triage, atIso) {
  const related = relatedHistory(unit, triage);
  return { note: historyNote(related, atIso), ids: related.slice(0, MAX_LISTED).map((h) => h.id) };
}

/**
 * Replaying a recorded request (the demo week replays the final test-bench run, recorded before work
 * orders listed past repairs): add the history to its draft work order. The AI's words are not changed,
 * and neither is the input. Returns a copy, or the same object when there is nothing to add.
 */
export function replayWorkOrderHistory(r) {
  const wo = r?.work_order;
  if (!wo || !r.triage || Array.isArray(wo.related_history)) return r;
  const { note, ids } = workOrderHistory(r.unit, r.triage, r.submitted_at);
  return { ...r, work_order: { ...wo, description: note ? `${wo.description}\n\n${note}` : wo.description, related_history: ids } };
}
