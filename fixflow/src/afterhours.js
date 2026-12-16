// What happens when something urgent arrives outside office hours. Decided by CODE.
// The manager is not expected to be watching the app at 2 am, so an escalation outside office
// hours phones the on-call technician and the manager straight away, and the tenant is told,
// in the same reply, who is coming and which number to call if nobody calls back. If no qualified
// technician can respond in time, the tenant is told that instead of a name.
// (In this class build the calls and texts are simulated and logged on the request.)
import { localParts } from './data.js';

export const OFFICE = {
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  open: 8 * 60, // 08:00
  close: 18 * 60, // 18:00
  manager_phone: '860-555-0100',
  emergency_line: '860-555-0199', // answering service, 24/7; rings the on-call tech and the manager
  callback_minutes: 15,
};

export function isAfterHours(iso) {
  const lp = localParts(iso);
  return !OFFICE.days.includes(lp.day) || lp.minutes < OFFICE.open || lp.minutes >= OFFICE.close;
}

// "8:00 am" for a local ISO time.
function clock(iso) {
  const m = localParts(iso).minutes;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

export function afterHoursPlan({ at, technician, triage, emergency = false }) {
  if (!at || !isAfterHours(at)) return null;
  // Only a technician who can actually respond in time is phoned and named to the tenant. When code found
  // no qualified technician inside the response window (technician.coverage_gap), nobody off duty is named:
  // the manager is phoned to send an outside emergency contractor, and the tenant is told exactly that.
  const reachable = technician && !technician.coverage_gap ? technician : null;
  const how = reachable?.available_how;
  const onCall = !how || how === 'on call today' || how === '24/7 service';
  const role = !reachable ? null
    : reachable.type === 'vendor' ? 'Vendor emergency line'
      : onCall ? 'On-call technician'
        : how === 'on shift now' ? 'Technician on shift'
          : `Technician starting at ${clock(reachable.available_at)}`;
  const who = !reachable ? null
    : reachable.type === 'vendor' ? 'our on-call team'
      : onCall ? `our on-call technician, ${reachable.name},`
        : how === 'on shift now' ? `our technician on duty, ${reachable.name},`
          : `our technician ${reachable.name}, who starts at ${clock(reachable.available_at)},`;
  const notify = [];
  if (reachable) notify.push({ who: role, name: reachable.name, phone: reachable.phone, how: 'Automatic phone call and text now, repeated every 5 minutes until someone answers' });
  notify.push({
    who: 'Property manager', name: 'Manager', phone: OFFICE.manager_phone,
    how: reachable ? 'Text and phone call now, whatever the hour' : 'Text and phone call now, whatever the hour: no technician is on call, so send an outside emergency contractor',
  });
  const gas = triage.category === 'gas';
  const tenant_line = [
    reachable
      ? `It's after office hours, so we are phoning ${who} and the building manager right now.`
      : "It's after office hours and no technician who can handle this is on call right now, so we are phoning the building manager, who will send an emergency contractor.",
    `If nobody calls you back within ${OFFICE.callback_minutes} minutes, call our 24-hour emergency line at ${OFFICE.emergency_line}.`,
    gas ? 'Do not wait for us to call 911 or the gas company if you smell gas.' : emergency ? 'If anyone is in danger, call 911 first.' : '',
  ].filter(Boolean).join(' ');
  return {
    summary: reachable
      ? `After hours: phoned ${reachable.name} and the manager at once`
      : 'After hours: no technician on call, so the manager was phoned at once to send an emergency contractor',
    technician_phoned: Boolean(reachable),
    notify,
    tenant_line,
    simulated: true,
  };
}

/**
 * Replaying a recorded request (the demo week replays the final test-bench run, recorded before code
 * stopped naming an off-duty technician): re-derive the code-written after-hours part with today's rules.
 * Only the after-hours sentence changes; the AI's own words stay as recorded, and the input is not changed.
 * Returns the request to show (a reworded copy, or the same object when nothing changes).
 */
export function replayAfterHours(r) {
  const old = r?.after_hours;
  if (!old?.tenant_line || !r.triage || !String(r.triage.tenant_reply || '').includes(old.tenant_line)) return r;
  const emergency = r.triage.emergency ?? /call 911 first/.test(old.tenant_line);
  const plan = afterHoursPlan({ at: r.last_activity || r.submitted_at, technician: r.technician, triage: r.triage, emergency });
  if (!plan || plan.tenant_line === old.tenant_line) return r;
  const swap = (s) => String(s).split(old.tenant_line).join(plan.tenant_line);
  return {
    ...r,
    triage: { ...r.triage, tenant_reply: swap(r.triage.tenant_reply) },
    conversation: (r.conversation || []).map((m) => (m.role === 'agent' && typeof m.text === 'string' ? { ...m, text: swap(m.text) } : m)),
    after_hours: { ...plan, reworded_on_replay: true },
  };
}
