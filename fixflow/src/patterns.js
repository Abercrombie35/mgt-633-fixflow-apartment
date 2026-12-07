// Building-wide pattern detection. Deterministic code over (a) this week's requests,
// using the issue tags the agent assigned, and (b) the repair history.
// Counting is done in code so the result is repeatable and auditable.
import { loadData, unitInfo, SIM } from './data.js';

export const TAG_GROUPS = {
  water_pressure: { tags: ['low_water_pressure', 'no_water'], label: 'low water pressure / no water' },
  leaks: { tags: ['ceiling_leak', 'leak_under_sink', 'ceiling_stain', 'water_in_light_fixture', 'burst_pipe_flooding', 'ceiling_sagging'], label: 'leaks' },
  heat: { tags: ['no_heat', 'insufficient_heat', 'thermostat', 'radiator_leak_noise'], label: 'heating failures' },
  hot_water: { tags: ['no_hot_water', 'water_heater'], label: 'no hot water' },
  roaches: { tags: ['cockroaches'], label: 'cockroaches' },
  mice: { tags: ['mice'], label: 'mice' },
  bedbugs: { tags: ['bedbugs'], label: 'bed bugs' },
  electrical: { tags: ['lights_flickering', 'breaker_tripping', 'power_out_unit', 'outlet_dead'], label: 'flickering lights / tripping breakers' },
  drains: { tags: ['drain_clog', 'sewage_backup', 'toilet_clog'], label: 'drain backups' },
};

const groupOf = (tag) => Object.entries(TAG_GROUPS).find(([, g]) => g.tags.includes(tag))?.[0] || null;

const ACTIONS = {
  water_pressure: { cause: 'a failing booster pump or pressure-reducing valve serving that zone', action: 'Have the plumber check the booster pump / PRV for this zone before visiting units one by one.' },
  leaks: { cause: 'a deteriorating shared riser or drain line in that stack', action: 'Inspect the shared riser behind the walls of this stack (camera the drain line) instead of patching each unit.' },
  heat: { cause: 'equipment at end of life', action: 'Stop patching: quote a replacement for this heating equipment and check the tenant has temporary heat.' },
  hot_water: { cause: 'a water heater or recirculation pump problem', action: 'Check the water heater and recirculation pump serving this zone.' },
  roaches: { cause: 'an infestation source near a common area such as the trash chute', action: 'Have the pest vendor treat the whole floor and the trash chute room, not single units.' },
  mice: { cause: 'an entry point in a shared wall or common area', action: 'Have the pest vendor seal entry points and treat the floor.' },
  bedbugs: { cause: 'spread between adjoining units', action: 'Inspect adjoining units (sides, above, below) per standard bed bug protocol.' },
  electrical: { cause: 'a loose neutral or failing sub-panel', action: 'SAFETY: send the licensed electrician to inspect the sub-panel for this wing today.' },
  drains: { cause: 'a blockage in a shared drain line', action: 'Snake / camera the shared drain line for this stack.' },
};

function eventsFrom(requests) {
  const { history } = loadData();
  const ev = [];
  for (const h of history) {
    const u = unitInfo(h.unit);
    if (!u || !h.issue_tag) continue;
    ev.push({ kind: 'history', id: h.id, unit: u.unit, floor: u.floor, stack: u.stack, wing: u.wing, tag: h.issue_tag, at: Date.parse(h.date + 'T12:00:00-05:00') });
  }
  for (const r of requests) {
    if (!r.triage || r.status === 'rejected' || r.duplicate_of) continue;
    const u = unitInfo(r.unit);
    if (!u) continue;
    const tags = new Map();
    for (const tag of [r.triage.issue_tag, ...(r.triage.secondary_tags || [])]) {
      const group = groupOf(tag);
      if (group && !tags.has(group)) tags.set(group, tag);
    }
    for (const tag of tags.values()) {
      ev.push({ kind: 'request', id: r.id, case_id: r.source_case_id, unit: u.unit, floor: u.floor, stack: u.stack, wing: u.wing, tag, at: Date.parse(r.submitted_at) });
    }
  }
  return ev.map((e) => ({ ...e, group: groupOf(e.tag) })).filter((e) => e.group);
}

const DAY = 86400e3;

/**
 * Rules:
 *  floor / wing cluster: >=3 distinct units on the same floor, same issue group, within 10 days (>=2 this week)
 *  stack cluster:        >=3 distinct units in the same vertical stack, same group, within 90 days (>=1 this week)
 *  repeat unit:          >=3 events in one unit, same group, within 180 days (>=1 this week)
 */
export function detectPatterns(requests, nowIso = SIM.now) {
  const now = Date.parse(nowIso);
  const weekStart = Date.parse(SIM.weekStart);
  const ev = eventsFrom(requests).filter((e) => e.at <= now);
  const out = [];

  const groupBy = (arr, keyFn) => arr.reduce((m, e) => { const k = keyFn(e); (m[k] ||= []).push(e); return m; }, {});
  const current = (arr) => arr.filter((e) => e.kind === 'request' && e.at >= weekStart);
  const distinctUnits = (arr) => [...new Set(arr.map((e) => e.unit))];

  // Floor / wing
  const recentFloor = ev.filter((e) => e.at >= now - 10 * DAY);
  for (const [k, arr] of Object.entries(groupBy(recentFloor, (e) => `${e.floor}|${e.group}`))) {
    const units = distinctUnits(arr);
    if (units.length < 3 || distinctUnits(current(arr)).length < 2) continue;
    const [floor, group] = k.split('|');
    const wings = [...new Set(arr.map((e) => e.wing))];
    const oneWing = wings.length === 1;
    out.push(build(oneWing ? 'wing_cluster' : 'floor_cluster', oneWing ? `Floor ${floor}, ${wings[0]} wing` : `Floor ${floor}`, group, arr, 10));
  }

  // Stack
  const recentStack = ev.filter((e) => e.at >= now - 90 * DAY);
  for (const [k, arr] of Object.entries(groupBy(recentStack, (e) => `${e.stack}|${e.group}`))) {
    const units = distinctUnits(arr);
    const floors = new Set(arr.map((e) => e.floor));
    if (units.length < 3 || floors.size < 3 || current(arr).length < 1) continue;
    const [stack, group] = k.split('|');
    if (group === 'roaches' || group === 'mice' || group === 'electrical') continue; // stack only matters for water lines
    out.push(build('stack_cluster', `Stack ${stack} (units ${[...floors].sort().map((f) => f + stack).join(', ')})`, group, arr, 90));
  }

  // Repeat unit
  const recentUnit = ev.filter((e) => e.at >= now - 180 * DAY);
  for (const [k, arr] of Object.entries(groupBy(recentUnit, (e) => `${e.unit}|${e.group}`))) {
    if (arr.length < 3 || current(arr).length < 1) continue;
    const [unit, group] = k.split('|');
    out.push(build('repeat_unit', `Unit ${unit}`, group, arr, 180));
  }

  // Drop a floor/wing cluster that is entirely contained in a stack cluster of the same group (same evidence twice)
  return out.sort((a, b) => sev(a) - sev(b) || b.count - a.count);
}

function sev(p) { return p.severity === 'high' ? 0 : p.severity === 'medium' ? 1 : 2; }

function build(type, scope, group, arr, windowDays) {
  const g = TAG_GROUPS[group];
  const a = ACTIONS[group] || { cause: 'a shared cause', action: 'Investigate the shared system.' };
  const units = [...new Set(arr.map((e) => e.unit))].sort();
  const reqIds = [...new Set(arr.filter((e) => e.kind === 'request').map((e) => e.id))];
  const caseIds = [...new Set(arr.filter((e) => e.kind === 'request' && e.case_id).map((e) => e.case_id))];
  const histIds = [...new Set(arr.filter((e) => e.kind === 'history').map((e) => e.id))];
  const what = type === 'repeat_unit'
    ? `${arr.length} ${g.label} reports in ${scope.toLowerCase()} within ${windowDays} days`
    : `${units.length} units reporting ${g.label} (${units.join(', ')}) within ${windowDays} days`;
  return {
    id: `${type}:${scope}:${group}`.replace(/[^a-z0-9:]+/gi, '-'),
    type, scope, group, issue_tags: [...new Set(arr.map((e) => e.tag))],
    units, request_ids: reqIds, case_ids: caseIds, history_ids: histIds,
    count: type === 'repeat_unit' ? arr.length : units.length,
    window_days: windowDays,
    explanation: `${what}. This may point to ${a.cause}.`,
    recommended_action: a.action,
    severity: group === 'electrical' ? 'high' : (type === 'repeat_unit' ? 'medium' : 'medium'),
  };
}
