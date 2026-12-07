// Log the simulated contact plan for urgent requests outside office hours.
import { localParts } from './data.js';

export const OFFICE = {
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  open: 8 * 60, // 08:00
  close: 18 * 60, // 18:00
  manager_phone: '860-555-0100',
};

export function isAfterHours(iso) {
  const lp = localParts(iso);
  return !OFFICE.days.includes(lp.day) || lp.minutes < OFFICE.open || lp.minutes >= OFFICE.close;
}

export function afterHoursPlan({ at, technician, triage }) {
  if (!at || !isAfterHours(at)) return null;
  const notify = [];
  if (technician) notify.push({ who: technician.type === 'vendor' ? 'Vendor emergency line' : 'On-call technician', name: technician.name, phone: technician.phone, how: 'Simulated call and text' });
  notify.push({ who: 'Property manager', name: 'Manager', phone: OFFICE.manager_phone, how: 'Simulated call and text' });
  const gas = triage.category === 'gas';
  const tenant_line = [
    `This demo logged an after-hours alert for ${technician ? `${technician.name} and the manager` : 'the manager'}.`,
    'For a real maintenance emergency, contact your building’s actual emergency line.',
    gas ? 'If you smell gas, leave and call 911 or your gas utility from outside.' : 'If anyone is in danger, call 911 from a safe place.',
  ].join(' ');
  return {
    summary: `Simulated after-hours alert for ${technician ? `${technician.name} and the manager` : 'the manager'}`,
    notify,
    tenant_line,
    simulated: true,
  };
}
