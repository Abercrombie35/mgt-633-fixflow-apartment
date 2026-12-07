// The professor's point: the most important rule ("gas, electrical and flooding always go to a person")
// must not rely on the AI noticing. These run the CODE safety net alone, with no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { safetyScan, enforce } from '../src/rules.js';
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

test('after hours: the tenant sees that the notification was simulated', () => {
  const plan = afterHoursPlan({ at: '2026-12-10T02:05:00-05:00', technician: { name: 'Marcus Reyes', phone: '860-555-0110', type: 'staff' }, triage: { category: 'gas' } });
  assert.match(plan.tenant_line, /Marcus Reyes/);
  assert.match(plan.tenant_line, /demo logged/);
  assert.match(plan.tenant_line, /call 911 or your gas utility from outside/);
  assert.doesNotMatch(plan.tenant_line, /555-/);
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
