// "Rules only" baseline: a keyword classifier with no AI. It is the "before" in the
// before/after comparison, and lets the app run offline with no key and no login.
import { loadData } from './data.js';
import { safetyScan } from './rules.js';

// Safety-net rule -> issue type. Used only when a request is reopened after the manager's decision
// (src/followup.js): the type picks the technician (gas and electrical need a licensed one), so it must
// come from the hazard, not from whichever keyword happens to be longest. There is no issue type for
// water in the electrical panel; the closest electrical one is used and the summary names the panel.
const RULE_TAG = {
  gas: 'gas_smell', 'gas-es': 'gas_smell', fire: 'fire_smoke', co: 'co_alarm_sounding', sparks: 'sparking_outlet',
  burning: 'burning_smell_electrical', wires: 'exposed_wiring', 'water-electric': 'water_in_light_fixture',
  'water-panel': 'water_in_light_fixture', flood: 'burst_pipe_flooding', sewage: 'sewage_backup', ceiling: 'ceiling_sagging',
  entrapment: 'elevator_entrapment', 'smoke-alarm-off': 'smoke_detector_missing_inoperable',
};

const KEYWORDS = {
  gas_smell: ['gas', 'rotten egg', 'sulfur', 'sulphur'],
  fire_smoke: ['fire', 'flames', 'smoke coming'],
  co_alarm_sounding: ['carbon monoxide', 'co alarm', 'co detector'],
  sparking_outlet: ['spark', 'sparks', 'popped'],
  burning_smell_electrical: ['burning smell', 'smells like burning', 'scorch', 'melted'],
  exposed_wiring: ['exposed wire', 'wires hanging', 'bare wire'],
  water_in_light_fixture: ['water from the light', 'light fixture', 'dripping from the light'],
  burst_pipe_flooding: ['flood', 'flooding', 'inches of water', 'burst', 'pouring', 'gushing', 'water everywhere'],
  sewage_backup: ['sewage', 'sewer'],
  ceiling_sagging: ['sagging', 'bulging', 'ceiling is bubbling'],
  elevator_entrapment: ['stuck in the elevator', 'trapped'],
  smoke_detector_missing_inoperable: ['took the smoke', 'removed the smoke', 'smoke detector down'],
  smoke_detector_chirp: ['chirp', 'chirping', 'beeping'],
  no_heat: ['no heat', 'heat is off', 'heat not working', 'heat isnt working', "heat isn't working", 'heat is out', 'freezing', 'heater not working', 'radiator cold', 'radiators are cold'],
  insufficient_heat: ['not warm enough', 'barely warm', 'heat is weak', 'only one room'],
  thermostat: ['thermostat'],
  radiator_leak_noise: ['radiator', 'banging', 'clanking'],
  ventilation_fan: ['exhaust fan', 'bathroom fan', 'vent fan'],
  no_hot_water: ['no hot water', 'cold water only', 'water is cold'],
  no_water: ['no water'],
  low_water_pressure: ['pressure', 'trickle', 'weak water'],
  water_intrusion: ['rain', 'raining', 'leaking in', 'leaks in', 'coming in through the window', 'roof leak', 'roof is leaking', 'water coming in', 'through the wall', 'storm'],
  ceiling_leak: ['leak', 'leaking', 'ceiling leak', 'leaking from the ceiling', 'dripping from ceiling', 'water stain spreading', 'ceiling is leaking'],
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
  in_unit_washer_dryer: ['washer', 'dryer', 'washing machine'],
  microwave: ['microwave'],
  garbage_disposal: ['disposal', 'garburator'],
  cockroaches: ['roach', 'roaches', 'cockroach'],
  mice: ['mouse', 'mice', 'rodent', 'droppings', 'rat ', 'rats', 'scratching in the wall'],
  bedbugs: ['bed bug', 'bedbug', 'bites'],
  entry_lock_broken: ['lock', 'deadbolt', 'key', 'keys', 'lock is broken', "key won't turn"],
  door_wont_close: ["door won't close", 'door doesnt close', 'door sticks'],
  window_broken: ['window is broken', 'cracked window', 'broken window', 'glass'],
  window_wont_lock: ["window won't lock", 'window latch'],
  window_draft: ['draft', 'drafty', 'cold air coming'],
  cabinet_door: ['cabinet'],
  drywall_damage: ['hole in the wall', 'drywall'],
  flooring: ['floor tile', 'floorboard', 'carpet'],
  mold_mildew: ['mold', 'mould', 'mildew', 'black spots', 'musty'],
  ceiling_stain: ['stain on the ceiling', 'ceiling stain'],
  paint: ['paint', 'peeling'],
  elevator_out: ['elevator'],
  hallway_lights: ['hallway light', 'stairwell light', 'hall light'],
  laundry_room: ['laundry room'],
  lobby_door_intercom: ['intercom', 'buzzer', 'lobby door'],
  trash_chute: ['trash chute', 'garbage chute'],
  parking_garage: ['garage', 'parking'],
  toilet_leak_base: ['around the base of the toilet', 'base of the toilet', 'toilet is leaking', 'leaking toilet', 'puddle by the toilet'],
  tub_shower: ['shower', 'bathtub', 'tub ', 'caulk', 'grout'],
  water_discolored: ['brown water', 'rusty water', 'yellow water', 'discolored', 'discoloured', 'water is brown', 'water looks brown', 'is brown', 'brownish', 'orange water', 'smells like metal'],
  sewer_smell: ['sewer smell', 'smells like sewer', 'smells like sewage', 'smells like poop', 'drain smell', 'smell from the drain'],
  heat_too_hot: ['too hot', 'way too hot', 'boiling in here', 'overheating', "can't turn the heat down", 'cant turn the heat down', 'heat won\'t turn off', 'sauna'],
  ac_not_cooling: ['air conditioning', 'a/c', ' ac ', 'ac unit', 'not cooling'],
  water_heater: ['water heater', 'hot water tank'],
  lockout_keys: ['locked out', 'lock myself out', 'locked myself out', 'lost my key', 'lost my keys', 'key fob', 'fob', 'key card', 'spare key'],
  structural_crack: ['crack in the wall', 'cracks in the wall', 'crack in the ceiling', 'crack in the foundation', 'big crack', 'cracking'],
  stairs_railing: ['railing', 'handrail', 'stair', 'stairs', 'step is loose', 'loose step'],
  exterior_grounds: ['ice', 'icy', 'snow', 'sidewalk', 'walkway', 'dumpster', 'trash area', 'garbage area', 'parking lot', 'pothole', 'gutter', 'tree branch', 'lawn'],
  other_pests: ['ants', 'ant ', 'bat ', 'bats', 'squirrel', 'raccoon', 'pigeon', 'wasp', 'bees', 'hornet', 'fleas', 'silverfish', 'spiders', 'termite'],
  not_maintenance: ['rent', 'late fee', 'lease', 'deposit', 'noise', 'noisy', 'loud music', 'neighbor', 'neighbour', 'wifi', 'wi-fi', 'internet', 'package', 'parking permit', 'without notice', 'without permission', 'came into my apartment', 'refund', 'billing', 'bill '],
};

// Whole-word start (so "rent" doesn't hit "different", "ice" doesn't hit "notice");
// short keywords must also end on a word boundary.
const hitCache = new Map();
function keywordHit(text, w) {
  const k = w.trim();
  let re = hitCache.get(k);
  if (!re) {
    const esc = k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    const start = /^\w/.test(k) ? '\\b' : '';
    const end = /\w$/.test(k) && k.length <= 4 ? '\\b' : '';
    re = new RegExp(start + esc + end);
    hitCache.set(k, re);
  }
  return re.test(text);
}

export function rulesTriage(req) {
  const { tagIndex } = loadData();
  const text = [(req.conversation || []).filter((m) => m.role === 'tenant').map((m) => m.text).join(' '), req.text || ''].join(' ').toLowerCase();
  let best = null;
  for (const [tag, words] of Object.entries(KEYWORDS)) {
    if (!tagIndex[tag]) continue;
    for (const w of words) {
      if (keywordHit(text, w)) {
        const def = tagIndex[tag];
        const score = (def.safety_critical ? 100 : 0) + w.length; // hazards win, longer phrase = more specific
        if (!best || score > best.score) best = { tag, def, score };
      }
    }
  }
  // Reopened by a hazard the keywords did not see as one (e.g. "water dripping into the breaker box" on a
  // dryer request reads as "Dripping faucet"): triage it as the hazard and keep the original problem as
  // "also mentioned".
  let hazard = null;
  if (req.reopened && !(best && best.def.safety_critical)) {
    const latest = (req.conversation || []).filter((m) => m.role === 'tenant').at(-1)?.text || '';
    const hit = safetyScan(latest).find((h) => tagIndex[RULE_TAG[h.id]]);
    if (hit) {
      const tag = RULE_TAG[hit.id];
      const was = req.triage?.issue_tag;
      hazard = { label: hit.label, secondary: was && was !== tag && tagIndex[was] ? [was] : [] };
      best = { tag, def: tagIndex[tag], score: Infinity };
    }
  }
  const words = text.split(/\s+/).filter(Boolean).length;
  const tenantTurns = (req.conversation || []).filter((m) => m.role === 'tenant').length;
  // Ask only on the first message. After the tenant has answered, decide; low confidence goes to the manager.
  const vague = tenantTurns <= 1 && (!best || (words < 12 && !best.def.safety_critical));
  const tag = best ? best.tag : 'other';
  const def = best ? best.def : tagIndex.other || { category: 'other', default_priority: 'P3' };
  return {
    needs_followup: vague,
    followup_questions: vague ? ['Can you tell us exactly where the problem is and how bad it is?', 'When did it start, and is it still happening?'] : [],
    category: def.category,
    issue_tag: tag,
    secondary_tags: hazard ? hazard.secondary : [],
    priority: def.default_priority || 'P3',
    guideline_ref: def.guideline_ref || 'Default priority for this issue type',
    safety_critical: Boolean(def.safety_critical),
    safety_reasons: hazard ? [`Safety check after the decision: ${hazard.label}`] : def.safety_critical ? [`Keyword match: ${def.label || tag}`] : [],
    confidence: best ? 0.7 : 0.3,
    summary: hazard ? `${hazard.label} in unit ${req.unit}` : best ? `${def.label || tag} in unit ${req.unit}` : `Unclear request from unit ${req.unit}`,
    reasoning: hazard ? `Reopened after the manager's decision: the safety check found "${hazard.label}", so the keyword rules triage it as "${tag}".` : best ? `Keyword rules matched "${tag}" and applied its default priority.` : 'No keyword matched.',
    tenant_reply: vague ? 'Thanks — we need a little more detail before we can schedule this.' : 'Thanks, we received your request and the manager will review it shortly.',
    injection_suspected: false,
  };
}
