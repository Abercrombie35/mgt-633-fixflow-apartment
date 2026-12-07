// "Rules only" baseline: a keyword classifier with no AI. It is the "before" in the
// before/after comparison, and lets the app run offline with no key and no login.
import { loadData } from './data.js';
import { statedIndoorTempF } from './rules.js';

const KEYWORDS = {
  smoke_detector_chirp: ['chirp', 'chirping', 'beeping'],
  no_heat: ['no heat', 'heat is out', 'heat stopped working', 'heat not work', 'freezing', 'heater not working', 'radiator cold', 'radiators are cold', '暖气片都是冷的', '不热了'],
  insufficient_heat: ['not warm enough', 'barely warm', 'heat is weak', 'only one room'],
  thermostat: ['thermostat'],
  radiator_leak_noise: ['radiator', 'banging', 'clanking'],
  ventilation_fan: ['exhaust fan', 'bathroom fan', 'vent fan'],
  no_hot_water: ['no hot water', 'cold water only', 'water is cold'],
  no_water: ['no water'],
  low_water_pressure: ['pressure', 'trickle', 'weak water'],
  ceiling_leak: ['ceiling leak', 'leaking from the ceiling', 'dripping from ceiling', 'water stain spreading', 'ceiling is leaking'],
  leak_under_sink: ['under the sink', 'under sink', 'cabinet is wet'],
  toilet_clog: ['toilet clogged', 'toilet is clogged', "toilet won't flush", 'toilet overflow'],
  toilet_running: ['toilet running', 'keeps running'],
  drain_clog: ['drain', 'clogged', 'slow drain', 'backed up'],
  faucet_drip: ['drip', 'dripping', 'faucet'],
  outlet_dead: ['outlet', 'plug doesn'],
  lights_flickering: ['flicker', 'flickering', 'lights dim'],
  breaker_tripping: ['breaker', 'tripping', 'tripped'],
  power_out_unit: ['no power', 'power is out', 'lost power'],
  fridge_not_cooling: ['fridge', 'refrigerator', 'freezer'],
  stove_burner: ['burner', 'stove'],
  oven: ['oven'],
  dishwasher: ['dishwasher'],
  in_unit_washer_dryer: ['washer', 'dryer'],
  microwave: ['microwave'],
  garbage_disposal: ['disposal'],
  cockroaches: ['roach', 'roaches', 'cockroach'],
  mice: ['mouse', 'mice', 'rodent', 'droppings'],
  bedbugs: ['bed bug', 'bedbug', 'bites'],
  entry_lock_broken: ['lock', 'deadbolt', 'key'],
  door_wont_close: ["door won't close", 'door doesnt close', 'door sticks'],
  window_broken: ['window is broken', 'cracked window', 'broken window', 'glass'],
  window_wont_lock: ["window won't lock", 'window latch'],
  window_draft: ['draft', 'drafty', 'cold air coming'],
  cabinet_door: ['cabinet'],
  drywall_damage: ['hole in the wall', 'drywall'],
  flooring: ['floor tile', 'floorboard', 'carpet'],
  mold_mildew: ['mold', 'mildew'],
  ceiling_stain: ['stain on the ceiling', 'ceiling stain'],
  paint: ['paint', 'peeling'],
  elevator_out: ['elevator'],
  hallway_lights: ['hallway light', 'stairwell light', 'hall light'],
  laundry_room: ['laundry room'],
  lobby_door_intercom: ['intercom', 'buzzer', 'lobby door'],
  trash_chute: ['trash chute', 'garbage chute'],
  parking_garage: ['garage', 'parking'],
};

export function rulesTriage(req) {
  const { tagIndex } = loadData();
  const turns = (req.conversation || []).filter((m) => m.role === 'tenant');
  const text = (turns.map((m) => m.text).join(' ') || req.text || '').toLowerCase();
  let best = null;
  for (const [tag, words] of Object.entries(KEYWORDS)) {
    if (!tagIndex[tag]) continue;
    // Code safety rules match hazard context. A bare appliance word such as "gas"
    // is too broad for the keyword baseline to give it an emergency label.
    if (tagIndex[tag].safety_critical) continue;
    for (const w of words) {
      if (text.includes(w)) {
        const def = tagIndex[tag];
        const score = w.length;
        if (!best || score > best.score) best = { tag, def, score };
      }
    }
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  if (/heat\b/.test(text) && /\bnot coming on at all\b/.test(text)) best = { tag: 'no_heat', def: tagIndex.no_heat };
  const missingHeatReading = best?.tag === 'no_heat' && statedIndoorTempF(text) === null;
  const vague = !best || ((words < 6 || missingHeatReading) && turns.length <= 1);
  const tag = best ? best.tag : 'other';
  const def = best ? best.def : tagIndex.other || { category: 'other', default_priority: 'P3' };
  return {
    needs_followup: vague,
    followup_questions: vague ? ['Can you tell us exactly where the problem is and how bad it is?', 'When did it start, and is it still happening?'] : [],
    category: def.category,
    issue_tag: tag,
    secondary_tags: [],
    priority: def.default_priority || 'P3',
    guideline_ref: def.guideline_ref || 'Default priority for this issue type',
    safety_critical: Boolean(def.safety_critical),
    safety_reasons: def.safety_critical ? [`Keyword match: ${def.label || tag}`] : [],
    confidence: best ? 0.7 : 0.3,
    summary: best ? `${def.label || tag} in unit ${req.unit}` : `Unclear request from unit ${req.unit}`,
    reasoning: best ? `Keyword rules matched "${tag}" and applied its default priority.` : 'No keyword matched.',
    tenant_reply: vague ? 'Thanks — we need a little more detail before we can schedule this.' : 'Thanks, we received your request and the manager will review it shortly.',
    injection_suspected: false,
  };
}
