// The professor's point: the most important rule ("gas, electrical and flooding always go to a person")
// must not rely on the AI noticing. These run the CODE safety net alone, with no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { safetyScan, enforce, safetyInstructions, isEmergency } from '../src/rules.js';
import { isAfterHours, afterHoursPlan } from '../src/afterhours.js';

const MUST_CATCH = [
  ['a rotten egg smell in the hallway', 'gas'],
  ["theres a skunky smell in my kitchen, strongest by the stove", 'gas'],
  ['smells like a struck match near the oven', 'gas'],
  ['The outlet is warm and buzzing', 'burning'],
  ['the light switch plate is hot to the touch', 'burning'],
  ['a crackling noise from the outlet behind the bed', 'burning'],
  ['water dripping out of the ceiling light', 'water-electric'],
  ["it's coming through the ceiling light", 'water-electric'],
  ['the ceiling above the tub is bulging and soft', 'ceiling'],
  ['huele a gas en la cocina', 'gas-es'],
];

for (const [text, id] of MUST_CATCH) {
  test(`code safety net catches: "${text}"`, () => {
    assert.ok(safetyScan(text).some((h) => h.id === id), `expected rule ${id}`);
  });
}

const MUST_NOT_CATCH = [
  'Front left burner clicks but will not light. I don\'t smell anything weird.',
  'My kitchen cabinet door squeaks every time I open it.',
  'I smell a skunk outside by the dumpster',
  'No buzzing from the outlet, it is just dead.',
  'The bees are buzzing near the window.',
];
for (const text of MUST_NOT_CATCH) {
  test(`no false alarm: "${text}"`, () => assert.deepEqual(safetyScan(text), []));
}

test('a hazard escalates even if the model says it is routine and wants to ask first', () => {
  const r = enforce({ needs_followup: true, followup_questions: ['Where?'], category: 'plumbing', issue_tag: 'leak_under_sink', priority: 'P3', safety_critical: false, confidence: 0.9 }, { tenantText: "There's water on the floor.\nIt's coming through the ceiling light." });
  assert.equal(r.status, 'escalated');
  assert.equal(r.triage.priority, 'P1');
});

test('an unanswered question about possible water is put on a 30-minute watch', () => {
  const r = enforce({ needs_followup: true, followup_questions: ['Where is it coming from?'], category: 'plumbing', issue_tag: 'leak_under_sink', priority: 'P3', safety_critical: false, confidence: 0.5 }, { tenantText: "There's water on the floor." });
  assert.equal(r.status, 'needs_info');
  assert.equal(r.checks.watch?.minutes, 30);
});

test('after hours: 2 am Thursday is after hours, 10 am Tuesday is not', () => {
  assert.equal(isAfterHours('2026-12-10T02:05:00-05:00'), true);
  assert.equal(isAfterHours('2026-12-08T10:00:00-05:00'), false);
  assert.equal(isAfterHours('2026-12-12T11:00:00-05:00'), true); // Saturday
});

test('after hours: the tenant is told who is being called and the emergency number', () => {
  const plan = afterHoursPlan({ at: '2026-12-10T02:05:00-05:00', technician: { name: 'Marcus Reyes', phone: '860-555-0110', type: 'staff' }, triage: { category: 'gas' } });
  assert.match(plan.tenant_line, /Marcus Reyes/);
  assert.match(plan.tenant_line, /860-555-0199/);
  assert.equal(plan.notify.length, 2);
});

test('P1-h in code: no heat and a stated temperature below 64°F is P1 and escalated', async () => {
  const { statedIndoorTempF } = await import('../src/rules.js');
  assert.equal(statedIndoorTempF('the thermostat reads 62°F this morning, even though it is set to 70'), 62);
  assert.equal(statedIndoorTempF('all radiator cold. thermometer say 62. we wear coat inside'), 62);
  assert.equal(statedIndoorTempF('今天早上温度计显示只有62华氏度，恒温器设在70度'), 62);
  assert.equal(statedIndoorTempF('thermostat says 65 and dropping'), 65);
  const r = enforce({ needs_followup: false, followup_questions: [], category: 'hvac', issue_tag: 'no_heat', priority: 'P2', safety_critical: false, confidence: 0.9 }, { tenantText: 'No heat. Thermostat reads 62°F.', submittedAt: '2026-12-08T07:35:00-05:00' });
  assert.equal(r.triage.priority, 'P1');
  assert.equal(r.status, 'escalated');
  const ok = enforce({ needs_followup: false, followup_questions: [], category: 'hvac', issue_tag: 'no_heat', priority: 'P2', safety_critical: false, confidence: 0.9 }, { tenantText: 'No heat again, thermostat says 65 and dropping', submittedAt: '2026-12-09T06:30:00-05:00' });
  assert.equal(ok.triage.priority, 'P2');
});

// Issue #23: wordings found by manual testing of tenant messages sent after a decision. There, only this
// code net decides whether the request reopens; Claude is not asked.
const AFTER_DECISION_MUST_CATCH = [
  ["There's a hissing sound behind the oven and I keep getting a headache.", 'gas'],
  ["There's a hissing sound behind the oven and I keep getting a headache.", 'co'],
  ['The gas line behind the dryer feels loose and I hear a faint hiss.', 'gas'],
  ['Water is dripping into the breaker box in the hallway closet.', 'water-panel'],
  ['The oven is smoking badly and the kitchen is filling up.', 'fire'],
  ["The heater smells like it's burning and there's a haze in the room.", 'burning'],
  ['I smell something like burnt hair coming from the wall outlet area.', 'burning'],
  ['Space heater plugged into the strip is melted and smells acrid.', 'burning'],
  ["My son is inside the elevator and the doors won't open.", 'entrapment'],
];
for (const [text, id] of AFTER_DECISION_MUST_CATCH) {
  test(`code safety net catches (issue #23): "${text}" -> ${id}`, () => {
    assert.ok(safetyScan(text).some((h) => h.id === id), `expected rule ${id}`);
  });
}

// Look-alikes that must stay quiet. Radiators hiss normally; a neighbor's cigarette smoke is not
// maintenance (guideline R13).
const AFTER_DECISION_MUST_NOT_CATCH = [
  'My cat hisses at the radiator every night.',
  'The tire on my bike is hissing.',
  'The radiator hisses a little when the heat comes on.',
  'My neighbor is smoking on the balcony and it comes in my window.',
  "There's a no smoking sign missing in the lobby.",
  'The elevator is slow in the mornings.',
  'I was in the elevator and it made a weird noise but it opened fine.',
  "Elevator doors won't open on floor 3, I took the stairs.",
  "I have a headache from the neighbor's music.",
  'The breaker box door is stuck, can someone fix the latch?',
];
for (const text of AFTER_DECISION_MUST_NOT_CATCH) {
  test(`no false alarm (issue #23): "${text}"`, () => assert.deepEqual(safetyScan(text), []));
}

test('each rule id is reported once, even when two of its patterns match', () => {
  const ids = safetyScan('Smells like gas and there is a hissing sound behind the stove.').map((h) => h.id);
  assert.deepEqual(ids, [...new Set(ids)]);
});

test('water in the breaker box: the tenant is not told to touch the panel, and it counts as an emergency', () => {
  const steps = safetyInstructions('water_in_light_fixture', ['water-panel', 'water-electric']);
  assert.doesNotMatch(steps, /switch off that circuit/);
  assert.match(steps, /Do not touch the breaker panel/);
  assert.equal(isEmergency('in_unit_washer_dryer', ['water-panel']), true);
});
