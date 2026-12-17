// Technician recommendation is decided by CODE (skills + shifts + on-call + load),
// never by the language model, so tenant text cannot pick or steer a technician.
import { loadData, localParts, toLocalIso, DAYS } from './data.js';

const LICENSED_ONLY = new Set(['gas', 'electrical']); // hazard trades need the licensed primary tech
const VENDOR_TAGS = {
  elevator_out: 'elevator', elevator_entrapment: 'elevator',
};

function hm(s) {
  const [h, m] = String(s).split(':').map(Number);
  return h * 60 + (m || 0);
}

/** Earliest time at or after `fromIso` the technician can start work. */
export function nextAvailable(tech, fromIso, priority) {
  const start = Date.parse(fromIso);
  const lp = localParts(fromIso);
  const urgent = priority === 'P1' || priority === 'P2';
  const shifts = tech.shifts || {};
  const always = tech.availability === '24/7' || (shifts.all && shifts.all[0] === '00:00');

  if (always) return { at: fromIso, how: '24/7 service' };

  // On-call staff cover urgent work any time on their on-call day (response within 1 hour).
  if (urgent && (tech.on_call || []).includes(lp.day)) {
    const sh = shifts[lp.day];
    const onShift = sh && lp.minutes >= hm(sh[0]) && lp.minutes < hm(sh[1]);
    return { at: toLocalIso(start + (onShift ? 0 : 3600e3)), how: onShift ? 'on shift now' : 'on call today' };
  }

  for (let d = 0; d < 8; d++) {
    const dayName = DAYS[(lp.dayIndex + d) % 7];
    const sh = shifts[dayName];
    if (!sh) continue;
    const s = hm(sh[0]);
    const e = hm(sh[1]);
    const dayStartMs = start - lp.minutes * 60e3 + d * 86400e3; // local midnight of that day
    if (d === 0) {
      if (lp.minutes < s) return { at: toLocalIso(dayStartMs + s * 60e3), how: 'shift starts later today' };
      if (lp.minutes < e) return { at: fromIso, how: 'on shift now' };
      continue;
    }
    return { at: toLocalIso(dayStartMs + s * 60e3), how: `next shift ${dayName}` };
  }
  return { at: null, how: 'no shift this week' };
}

function skillLevel(tech, category) {
  if ((tech.primary_skills || []).includes(category)) return 2;
  if ((tech.secondary_skills || []).includes(category)) return 1;
  return 0;
}

/**
 * Deterministic assignment rule (also used to fill the answer key's technician_id):
 *  - candidates: technicians with the category as a skill (licensed trades: primary skill only;
 *    elevator breakdowns: the elevator vendor only)
 *  - P1/P2: earliest available first, then primary skill, then fewest open jobs, then id
 *  - P3/P4: primary skill first, then fewest open jobs, then earliest available, then id
 */
export function recommendTechnician({ category, issue_tag, priority, submitted_at }, loadAdjust = {}) {
  const { technicians } = loadData();
  if (category === 'non_maintenance') return null; // the office answers; no technician
  const needVendor = VENDOR_TAGS[issue_tag];
  let pool = technicians.filter((t) => {
    if (needVendor) return t.type === 'vendor' && (t.primary_skills || []).includes('elevator_common');
    if (t.type === 'vendor' && category === 'elevator_common') return false; // vendor only does elevators
    const lvl = skillLevel(t, category);
    if (LICENSED_ONLY.has(category)) return lvl === 2;
    return lvl > 0;
  });
  if (!pool.length) pool = technicians.filter((t) => t.type !== 'vendor');

  const urgent = priority === 'P1' || priority === 'P2';
  const ranked = pool
    .map((t) => {
      const av = nextAvailable(t, submitted_at, priority);
      return {
        tech: t,
        avail: av,
        availMs: av.at ? Date.parse(av.at) : Infinity,
        level: skillLevel(t, category) || (needVendor ? 2 : 0),
        load: (t.open_jobs || 0) + (loadAdjust[t.id] || 0),
      };
    })
    .sort((a, b) => {
      const keys = urgent
        ? [a.availMs - b.availMs, b.level - a.level, a.load - b.load]
        : [b.level - a.level, a.load - b.load, a.availMs - b.availMs];
      for (const k of keys) if (k) return k;
      return a.tech.id.localeCompare(b.tech.id);
    });

  const best = ranked[0];
  if (!best) return null;
  // Other technicians who could equally do the job: same skill level as the pick and, for urgent work,
  // able to start inside the response window. Used by the test bench to give credit for either.
  const pdef = loadData().priorityIndex?.[priority];
  const windowMs = ((pdef?.respond_within_hours ?? pdef?.correct_within_hours ?? 24) * 3600e3);
  const equallyGood = ranked.filter((r) => r.level === best.level && (!urgent || r.availMs - Date.parse(submitted_at) <= windowMs)).map((r) => r.tech.id);
  const why = [];
  why.push(best.level === 2 ? `primary skill: ${category}` : `can handle ${category}`);
  if ((best.tech.licenses || []).length && LICENSED_ONLY.has(category)) why.push(`licensed (${best.tech.licenses.join(', ')})`);
  why.push(best.avail.how);
  why.push(`${best.load} open job${best.load === 1 ? '' : 's'}`);
  return {
    id: best.tech.id,
    name: best.tech.name,
    type: best.tech.type,
    phone: best.tech.phone,
    available_at: best.avail.at,
    available_how: best.avail.how,
    reason: `${urgent ? 'Urgent: earliest available qualified tech' : 'Routine: best-matched tech with lightest load'} — ${why.join('; ')}`,
    equally_good: equallyGood.includes(best.tech.id) ? equallyGood : [best.tech.id, ...equallyGood],
    alternatives: ranked.slice(1, 4).map((r) => ({ id: r.tech.id, name: r.tech.name, available_at: r.avail.at, how: r.avail.how, open_jobs: r.load })),
  };
}
