// What happens when something urgent arrives outside office hours. Decided by CODE.
// The manager is not expected to be watching the app at 2 am, so an escalation outside office
// hours phones the on-call technician and the manager straight away, and the tenant is told,
// in the same reply, who is coming and which number to call if nobody calls back.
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

export function afterHoursPlan({ at, technician, triage, emergency = false }) {
  if (!at || !isAfterHours(at)) return null;
  const tech = technician && technician.type !== 'vendor' ? technician : null;
  const notify = [];
  if (technician) notify.push({ who: technician.type === 'vendor' ? 'Vendor emergency line' : 'On-call technician', name: technician.name, phone: technician.phone, how: 'Automatic phone call and text now, repeated every 5 minutes until someone answers' });
  notify.push({ who: 'Property manager', name: 'Manager', phone: OFFICE.manager_phone, how: 'Text and phone call now, whatever the hour' });
  const gas = triage.category === 'gas';
  const tenant_line = [
    `It's after office hours, so we are phoning ${tech ? `our on-call technician, ${tech.name},` : 'our on-call team'} and the building manager right now.`,
    `If nobody calls you back within ${OFFICE.callback_minutes} minutes, call our 24-hour emergency line at ${OFFICE.emergency_line}.`,
    gas ? 'Do not wait for us to call 911 or the gas company if you smell gas.' : emergency ? 'If anyone is in danger, call 911 first.' : '',
  ].filter(Boolean).join(' ');
  return {
    summary: `After hours: phoned ${technician ? technician.name : 'the on-call team'} and the manager at once`,
    notify,
    tenant_line,
    simulated: true,
  };
}
