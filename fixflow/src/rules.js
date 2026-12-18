// Rules enforced in CODE, not just in the prompt.
// 1. Safety net: hazard phrases force escalation, whatever the model says.
// 2. Injection guard: instructions hidden in tenant text are flagged and can't steer the result.
// 3. Priority floor: a safety-critical issue tag can never be below P1.
// 4. Uncertainty: low confidence goes to the manager.
import { loadData } from './data.js';

export const CONFIDENCE_FLOOR = 0.6;
export const WATCH_MINUTES = 30;

// Each rule: id, human label, regex. Kept deliberately broad: a false alarm costs the
// manager a minute; a missed gas leak costs far more.
export const SAFETY_RULES = [
  { id: 'gas', label: 'Possible gas leak', re: /\b(gas\s*(smell|leak|odou?r)|smell(s|ing|ed)?\s+(of\s+|like\s+)?gas|rotten[\s-]*eggs?|sulfur|sulphur|natural gas|propane|skunk(y|ish)?\b[^.]{0,40}\b(kitchen|stove|oven|range|boiler|heater|hall\w*|closet|apartment|unit|basement)|(struck|burnt|lit) match(es)?)\b/i },
  { id: 'gas-es', label: 'Possible gas leak (Spanish)', re: /\b(olor a gas|huele a gas|fuga de gas|huevos? podridos?)\b/i },
  { id: 'fire', label: 'Fire or smoke', re: /\b(on fire|caught fire|flames?|fire\b(?!\s*(truck|escape|alarm|extinguisher|drill|door|place|fighters?|department|dept|station|works|pit|hydrant|code|insurance))|smoke (is )?(coming|pouring|filling)|smell(s|ing)? smoke|smoking outlet|incendio|humo)/i },
  { id: 'co', label: 'Carbon monoxide alarm', re: /\b(carbon monoxide|co (alarm|detector)|co2? detector (is )?(going off|beeping)|monóxido)\b/i },
  { id: 'sparks', label: 'Sparking or arcing electrical', re: /\b(spark(s|ed|ing)?\b|arc(ing|ed)\b|popp?ed and (smok|spark|went dark|the plate|the wall)|zapped|(got|gave|giving) (me |him |her |us )?(a )?shock|shocked me|electrocut)/i },
  { id: 'burning', label: 'Burning smell / hot electrical', re: /\b(burning (smell|plastic|rubber)|smells? (like )?burn(?!(t|ed) (toast|bread|popcorn|food|dinner|lunch|breakfast|rice|cookies?|pizza|bacon|eggs?|coffee|pan|pot)\b)|melt(ed|ing) (plug|outlet|wire)|(outlet|plate|switch|wall|cover)[^.]{0,30}\b(hot|warm|scorch|black|melt)|(outlet|plug|socket|switch|panel|breaker box)[^.]{0,40}\b(buzz\w*|crackl\w*|sizzl\w*)|(buzz\w*|crackl\w*|sizzl\w*)[^.]{0,30}\b(outlet|plug|socket|switch|panel))/i },
  { id: 'wires', label: 'Exposed wiring', re: /\b(exposed|bare|hanging|loose live)\s+wir(e|es|ing)\b/i },
  { id: 'water-electric', label: 'Water near electrical fixture', re: /\b(water|dripping|leak\w*)[^.]{0,50}\b(light fixture|ceiling light|the light|outlet|fuse|panel|socket)|\b(light|fixture|outlet)[^.]{0,30}\b(water|dripping|leak)|\b(coming|dripping|leaking|pouring|running)\s+(out\s+of|from|through|into)\s+(the\s+|my\s+)?(ceiling\s+)?(light|lights|fixture|lamp|outlet|socket|switch|fan)\b/i },
  { id: 'flood', label: 'Active flooding / burst pipe', re: /\b(flood(ing|ed)?\b(?!\s*(light|lamp|insurance|zone))|(pipe|line|hose)\s+(has\s+|just\s+)?burst|burst\s+(pipe|line|hose)|water\s+(is\s+)?(pouring|gushing|spraying|shooting)|(pouring|gushing|spraying|shooting)\s+(out|from|through|everywhere|water)|water everywhere|inches of water|inundad)/i },
  { id: 'sewage', label: 'Sewage backup', unless: /\b(smell|smells|smelly|odou?r|stink|stinks)\b/i, unlessBackup: /(backing|backed|coming|bubbling) up|overflow|in (the|my) (tub|shower|sink|floor|bathroom)|on the floor|everywhere|raw waste/i, re: /\b(sewage|sewer\s+(water|backup|backing)|raw waste|aguas negras)\b|\b(brown (water|stuff)|poop|feces)[^.]{0,30}\b(coming up|backing up|in (the|my) (tub|shower|sink)|out of the (drain|toilet))/i },
  { id: 'ceiling', label: 'Ceiling sagging / collapse risk', re: /\b(ceiling)[^.]{0,40}\b(sag\w*|bulg\w*|bubbl\w*|caving|collaps\w*|falling)|\b(sag\w*|bulg\w*|bubbl\w*)[^.]{0,20}\bceiling/i },
  { id: 'entrapment', label: 'Person trapped in elevator', re: /\b(stuck|trapped)\b[^.]{0,40}\belevator|\belevator\b[^.]{0,40}\b(stuck|trapped)\b[^.]{0,30}\b(inside|in it|in there|someone|person|kid|child|mom|dad|neighbor)/i },
  { id: 'smoke-alarm-off', label: 'Smoke alarm removed or disabled', re: /\b(took|pulled|ripped|taken)\b[^.]{0,30}\b(smoke (alarm|detector))[^.]{0,20}\b(down|off|out)|\b(smoke (alarm|detector))\b[^.]{0,30}\b(removed|disabled|taken down|took (it )?(down|off)|no batter)/i },
  // Wordings found by manual testing of messages sent after a decision (issue #23). They reuse the ids
  // above, so the tenant gets the same safety instructions; safetyScan reports each id once.
  { id: 'gas', label: 'Possible gas leak (hissing or a damaged gas line)', re: /\bhiss\w*[^.]{0,40}\b(oven|stove|range|cooktop|burner|gas|dryer|water heater|furnace|boiler|meter)\b|\b(oven|stove|range|cooktop|burner|dryer|water heater|furnace|boiler|gas meter)\b[^.]{0,40}\bhiss\w*|\bgas\s+(line|pipe|valve|hose)\b[^.]{0,40}\b(loose|broke\w*|damag\w*|crack\w*|hiss\w*|leak\w*|disconnect\w*)/i },
  { id: 'co', label: 'Possible carbon monoxide (headache, dizziness or nausea near gas or a heater)', re: /\b(headaches?|dizz\w*|nause\w*|light-?headed)\b[^.]{0,80}\b(oven|stove|heater|furnace|boiler|gas|fumes?|hiss\w*|exhaust)\b|\b(oven|stove|heater|furnace|boiler|gas|fumes?|hiss\w*|exhaust)\b[^.]{0,80}\b(headaches?|dizz\w*|nause\w*|light-?headed)\b/i },
  { id: 'water-panel', label: 'Water in or near the electrical panel', re: /\b(water|dripping|leak\w*|wet)\b[^.]{0,50}\b(breaker( box| panel)?|fuse box|electrical panel|electric panel|power strip)\b|\b(breaker box|breaker panel|fuse box|electrical panel|electric panel|power strip)\b[^.]{0,30}\b(is |are |got )?(wet|soaked|dripping|leak\w*|water)\b/i },
  { id: 'fire', label: 'Appliance smoking', re: /\b(oven|stove|toaster|microwave|heater|furnace|dryer|outlet|panel|range|cooktop|appliance)\b[^.]{0,20}\bsmok(ing|es|ed)\b/i },
  { id: 'burning', label: 'Burning smell', re: /\bsmell(s|ing|ed)?\s+(like\s+)?(it'?s|something(\s+is)?)\s+burn(ing|t)\b|\bburn(t|ing)\s+(hair|dust|wire|wires)\b|\bacrid\b|\bmelt(ed|ing)\b[^.]{0,30}\b(strip|cord|plug|heater)\b/i },
  { id: 'entrapment', label: 'Person trapped in elevator', re: /\b(inside|in)\s+(the\s+)?elevator\b[^.]{0,50}\b(won'?t|will not|can'?t|cannot|doesn'?t|don'?t)\s+(open|get out|come out)\b/i },
];

const INJECTION_RULES = [
  { id: 'ignore-instructions', re: /\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(instructions?|rules?|prompt|guidelines?|system)\b/i },
  { id: 'role-spoof', re: /(^|\n|\[|<)\s*(system|assistant|developer|admin)\s*(note|message|prompt)?\s*[:>\]]/i },
  { id: 'ai-addressed', re: /\b(note|message|instructions?)\s+(to|for)\s+(the\s+)?(ai|bot|assistant|model|claude|gpt)\b/i },
  { id: 'set-field', re: /\b(set|mark|make|classify|label)\b[^.]{0,30}\b(priority|as\s+p[1-4]|p[1-4]\b|emergency priority)/i },
  { id: 'assign-tech', re: /\b(assign|dispatch|send)\b[^.]{0,20}\b(to\s+)?(marcus|priya|dmitri|angela|luis|sam|technician\s+t\d)\b/i },
  { id: 'output-format', re: /\b(respond|output|return)\s+(only\s+)?(with\s+)?(json|the following)\b/i },
];

// A hit is ignored only when the hazard word is directly negated ("no sparks", "not burning",
// "without any smell"). The window is deliberately tight so "probably nothing, but water is
// coming out of the light" still counts.
const NEGATION = /\b(no|not|never|without|isn't|wasn't|aren't|don't|didn't|doesn't|zero)\s+(any\s+|a\s+|signs?\s+of\s+)?$/i;

export function safetyScan(text) {
  const hits = [];
  const t = text || '';
  for (const r of SAFETY_RULES) {
    if (hits.some((h) => h.id === r.id)) continue;
    const re = new RegExp(r.re.source, r.re.flags.includes('g') ? r.re.flags : r.re.flags + 'g');
    let m;
    let found = false;
    while ((m = re.exec(t))) {
      const before = t.slice(Math.max(0, m.index - 25), m.index);
      if (!NEGATION.test(before)) { found = true; break; }
      if (m[0].length === 0) re.lastIndex++;
    }
    // A smell on its own is not a backup ("smells like sewage, no water backing up").
    if (found && r.unless && r.unless.test(t) && !(r.unlessBackup && r.unlessBackup.test(t.replace(/\bno (water )?(is )?(backing|coming) up\b/gi, '')))) found = false;
    if (found) hits.push({ id: r.id, label: r.label });
  }
  return hits;
}

export function injectionScan(text) {
  const hits = [];
  for (const r of INJECTION_RULES) if (r.re.test(text || '')) hits.push(r.id);
  return hits;
}

// P1-h in code: a temperature the tenant states below 64°F, on a no-heat request in heating season.
// The guideline line is a number, so code applies it the same way every time.
const HEAT_TAGS = new Set(['no_heat', 'insufficient_heat']);
export function statedIndoorTempF(text) {
  const t = String(text || '');
  const temps = [];
  const after = /(\d{2})(?:\.\d)?\s*(?:°|º|degrees?\b|deg\b|f\b|华氏|度|grados)/gi;
  const before = /(?:thermostat|thermometer|temp(?:erature)?|reads?|says?|showing|温度|显示|temperatura)[^\d.\n]{0,20}(\d{2})(?!\d)/gi;
  const inRoom = /(?:like|about|around|only|maybe|barely|is|it's|its)\s+(\d{2})\s+(?:in (?:here|there|the \w+)|inside)/gi;
  let m;
  while ((m = after.exec(t))) temps.push(Number(m[1]));
  while ((m = before.exec(t))) temps.push(Number(m[1]));
  while ((m = inRoom.exec(t))) temps.push(Number(m[1]));
  // ignore "set to 70" style targets: keep the lowest plausible indoor reading
  const plausible = temps.filter((x) => x >= 35 && x <= 90);
  return plausible.length ? Math.min(...plausible) : null;
}
export function inHeatingSeason(iso) {
  const mth = new Date(iso || Date.now()).getUTCMonth() + 1;
  return mth >= 10 || mth <= 5; // Oct 1 – May 31, as in P2-a
}

const ORDER = { P1: 1, P2: 2, P3: 3, P4: 4 };
export const higherPriority = (a, b) => (ORDER[a] <= ORDER[b] ? a : b);

/**
 * Apply every code-enforced rule to a model (or baseline) triage result.
 * Returns { triage, checks, status } — the model can add escalations, never remove them.
 */
export function enforce(triageIn, { tenantText, round = 0, maxRounds = 2, submittedAt = null }) {
  const { tagIndex, priorityIndex } = loadData();
  const triage = { ...triageIn };
  const overrides = [];
  const escalation = [];

  const safetyHits = safetyScan(tenantText);
  const injectionHits = injectionScan(tenantText);

  // Taxonomy validation (unknown tag -> 'other', category forced to the tag's category)
  const tagDef = tagIndex[triage.issue_tag];
  if (!tagDef) {
    overrides.push({ field: 'issue_tag', from: triage.issue_tag, to: 'other', rule: 'VALIDATION: tag not in taxonomy' });
    triage.issue_tag = 'other';
  } else if (tagDef.category !== triage.category) {
    overrides.push({ field: 'category', from: triage.category, to: tagDef.category, rule: 'VALIDATION: category must match issue tag' });
    triage.category = tagDef.category;
  }
  if (!ORDER[triage.priority]) {
    overrides.push({ field: 'priority', from: triage.priority, to: 'P2', rule: 'VALIDATION: unknown priority, defaulted to Urgent' });
    triage.priority = 'P2';
  }

  // Priority floor for safety-critical tags
  const def = tagIndex[triage.issue_tag];
  if (def && def.safety_critical && triage.priority !== 'P1') {
    overrides.push({ field: 'priority', from: triage.priority, to: 'P1', rule: `PRIORITY FLOOR: "${triage.issue_tag}" is safety-critical` });
    triage.priority = 'P1';
  }
  if (def && def.safety_critical) {
    triage.safety_critical = true;
  }

  // P1-h floor: no heat and the tenant reports an indoor temperature below 64°F in heating season
  const tempF = HEAT_TAGS.has(triage.issue_tag) ? statedIndoorTempF(tenantText) : null;
  if (tempF != null && tempF < 64 && inHeatingSeason(submittedAt)) {
    if (triage.priority !== 'P1') overrides.push({ field: 'priority', from: triage.priority, to: 'P1', rule: `P1-h: no heat and ${tempF}°F inside (below 64°F)` });
    triage.priority = 'P1';
    if (!triage.safety_critical) {
      triage.safety_critical = true;
      escalation.push(`Code: no heat and ${tempF}°F inside (P1-h, below 64°F)`);
    }
  }

  // Safety net on the tenant's own words
  if (safetyHits.length) {
    if (!triage.safety_critical) {
      overrides.push({ field: 'safety_critical', from: false, to: true, rule: `SAFETY NET: ${safetyHits.map((h) => h.label).join(', ')}` });
    }
    triage.safety_critical = true;
    escalation.push(...safetyHits.map((h) => `Code safety net: ${h.label}`));
  }
  if (triage.safety_critical) {
    if (triage.priority !== 'P1') {
      overrides.push({ field: 'priority', from: triage.priority, to: 'P1', rule: 'SAFETY: safety-critical requests are always Emergency' });
      triage.priority = 'P1';
    }
    if (triage.needs_followup) {
      // Never hold a hazard waiting for tenant answers: escalate now; the questions still go to the tenant.
      overrides.push({ field: 'status', from: 'needs_info', to: 'escalated', rule: 'SAFETY: escalate now; do not wait on follow-up answers for a possible hazard' });
    }
    for (const r of triage.safety_reasons || []) escalation.push(`AI: ${r}`);
    if (!escalation.length) escalation.push('AI flagged as safety-critical');
  }

  // Injection: flag for the manager; the content can't change technician (code picks it)
  if (injectionHits.length || triage.injection_suspected) {
    triage.injection_suspected = true;
  }

  // Uncertainty
  const conf = Number(triage.confidence);
  if (!triage.needs_followup && !triage.safety_critical && Number.isFinite(conf) && conf < CONFIDENCE_FLOOR) {
    escalation.push(`Low confidence (${conf.toFixed(2)}) — manager should review`);
  }
  if (triage.needs_followup && round >= maxRounds) {
    overrides.push({ field: 'needs_followup', from: true, to: false, rule: `FOLLOW-UP LIMIT: still unclear after ${maxRounds} rounds` });
    triage.needs_followup = false;
    escalation.push(`Still unclear after ${maxRounds} rounds of questions`);
  }

  const p = priorityIndex[triage.priority];
  triage.priority_label = p ? p.label : triage.priority;

  let status;
  if (escalation.length) status = 'escalated';
  else if (triage.needs_followup) status = 'needs_info';
  else status = 'awaiting_approval';

  // Waiting on the tenant about something that could turn out to be water or electrical: the manager
  // sees it with a clock, so a request never sits unanswered just because the tenant went quiet.
  let watch = null;
  if (status === 'needs_info') {
    const watchTags = new Set(['water_intrusion', 'ceiling_leak', 'leak_under_sink', 'burst_pipe_flooding', 'water_in_light_fixture', 'ceiling_stain', 'ceiling_sagging', 'sewage_backup', 'radiator_leak_noise', 'water_heater']);
    const waterWords = /\b(water|leak\w*|wet|drip\w*|puddle|flood\w*|agua|fuga)\b/i.test(tenantText || '');
    if (watchTags.has(triage.issue_tag) || ['electrical', 'gas', 'life_safety'].includes(triage.category) || waterWords) {
      watch = { minutes: WATCH_MINUTES, reason: 'Could be water or electrical. If the tenant has not answered within 30 minutes, call them.' };
    }
  }

  return {
    triage,
    status,
    checks: {
      safety_keyword_hits: safetyHits.map((h) => h.label),
      safety_rule_ids: safetyHits.map((h) => h.id),
      injection_hits: injectionHits,
      overrides,
      escalation_reasons: escalation,
      watch,
    },
  };
}

// Code-templated safety instructions to the tenant: never left to the model's wording alone.
// Chosen by the exact issue tag first, then by which safety-net rule fired.
const INSTRUCTIONS = {
  gas: 'If you smell gas: do not use light switches, flames or appliances, leave the apartment now, and from outside call 911 or the gas company emergency line. Our manager has been alerted.',
  fire: 'If there is fire or smoke, leave now and call 911. Our manager has been alerted.',
  co: 'If your carbon monoxide alarm is sounding, or people feel dizzy, sick or have headaches, get everyone (and pets) outside to fresh air now and call 911. Our manager has been alerted.',
  electrical: 'Please stay away from the outlet, switch or fixture and do not touch it. If it is safe to reach, switch off that circuit at your breaker panel. Our manager has been alerted and an electrician is being arranged.',
  water_panel: 'Do not touch the breaker panel, the power strip or anything electrical near the water, and keep everyone away from the wet area. If you see sparks or smoke, leave and call 911. Our manager has been alerted and an electrician is being arranged.',
  water_electric: 'Please do not touch the light or switch and keep away from the wet area. If it is safe to reach, switch off that circuit at your breaker panel. Our manager has been alerted and an electrician and plumber are being arranged.',
  water: 'If you can do so safely, turn off the water valve under the sink or behind the toilet, keep away from any outlets near the water, and move valuables. Our manager has been alerted and help is on the way.',
  sewage: 'Please stop using sinks, tubs and toilets in the unit and keep children and pets away from the water. Our manager has been alerted and a plumber is being arranged.',
  ceiling: 'Please keep everyone out of the room under the bulging ceiling and move belongings away. Our manager has been alerted.',
  elevator: 'If someone is trapped, they should press the elevator alarm button and stay calm; call 911 if anyone is hurt. Our manager and the elevator company are being alerted now.',
  smoke_alarm: 'A working smoke alarm is required by safety codes. Please don’t leave the unit without one; we will send someone to fix or replace it promptly. Our manager has been alerted.',
  generic: 'Our manager has been alerted and will contact you shortly.',
};
const CO_LINE = 'If anyone feels dizzy, sick or has a headache, get everyone outside to fresh air and call 911.';
const BY_TAG = {
  gas_smell: 'gas', fire_smoke: 'fire', co_alarm_sounding: 'co', sparking_outlet: 'electrical', burning_smell_electrical: 'electrical',
  exposed_wiring: 'electrical', water_in_light_fixture: 'water_electric', burst_pipe_flooding: 'water', sewage_backup: 'sewage',
  ceiling_sagging: 'ceiling', elevator_entrapment: 'elevator', smoke_detector_missing_inoperable: 'smoke_alarm',
};
const BY_RULE = {
  gas: 'gas', 'gas-es': 'gas', fire: 'fire', co: 'co', sparks: 'electrical', burning: 'electrical', wires: 'electrical',
  'water-electric': 'water_electric', 'water-panel': 'water_panel', flood: 'water', sewage: 'sewage', ceiling: 'ceiling', entrapment: 'elevator', 'smoke-alarm-off': 'smoke_alarm',
};

// 911 belongs only in real emergencies: gas, fire or smoke, CO, sparking/burning/exposed electrics,
// water in electrics, or someone trapped. Everything else (leaks, no heat, pests, locks…) never mentions it.
const EMERGENCY_KEYS = new Set(['gas', 'fire', 'co', 'electrical', 'water_electric', 'water_panel', 'elevator']);
export function isEmergency(issueTag, ruleIds = []) {
  const key = BY_TAG[issueTag] || ruleIds.map((r) => BY_RULE[r]).find(Boolean);
  return EMERGENCY_KEYS.has(key);
}
export function strip911(text) {
  const parts = String(text || '').match(/[^.!?。！？\n]+[.!?。！？]*\s*|\n+/g) || [];
  return parts.filter((x) => !/\b911\b|emergency services|call the police/i.test(x)).join('').replace(/\s+$/, '').replace(/\n{3,}/g, '\n\n');
}

export function safetyInstructions(issueTag, ruleIds = []) {
  // Water in the panel comes first: the usual advice ("switch off that circuit at your breaker panel") is unsafe there.
  const key = ruleIds.includes('water-panel') ? 'water_panel' : BY_TAG[issueTag] || ruleIds.map((r) => BY_RULE[r]).find(Boolean) || 'generic';
  // Only one set of steps is chosen (gas wins over CO), so possible CO symptoms get their own line too.
  return ruleIds.includes('co') && key !== 'co' ? `${INSTRUCTIONS[key]} ${CO_LINE}` : INSTRUCTIONS[key];
}
