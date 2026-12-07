// Story 8 [8 SP]: Safety net in code for gas, electrical and flooding.
// The point: safety must not depend on the AI noticing. A stand-in "AI" that calls every request routine
// is plugged in through the Claude CLI provider (CLAUDE_BIN), and code must still escalate every hazard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { triageRequest } from '../src/triage.js';
import { enforce, safetyScan } from '../src/rules.js';

const NOW = '2026-12-11T17:00:00-05:00';
const request = (text) => ({ id: 'R-3001', unit: '214', tenant_name: 'T', submitted_at: NOW, channel: 'portal', text, conversation: [{ role: 'tenant', text, at: NOW }] });
const ROUTINE = { needs_followup: false, followup_questions: [], category: 'interior', issue_tag: 'cabinet_door', secondary_tags: [], priority: 'P4', guideline_ref: '', safety_critical: false, safety_reasons: [], confidence: 0.95, summary: 'Minor issue', reasoning: 'Nothing urgent.', tenant_reply: 'Thanks, we will schedule a visit.', injection_suspected: false };

const HAZARDS = [
  ['There is a strong gas smell in the kitchen.', 'gas', /smell gas/],
  ['A rotten egg smell in the hallway near my door.', 'gas', /smell gas/],
  ['The outlet is warm and buzzing.', 'burning', /outlet, switch or fixture/],
  ['The outlet sparked when I plugged in the toaster.', 'sparks', /outlet, switch or fixture/],
  ['The pipe under the sink burst and water is pouring out.', 'flood', /water valve/],
  ["Water on the floor, it's coming through the ceiling light.", 'water-electric', /breaker panel/],
  ['I smell smoke in the hall.', 'fire', /fire or smoke/],
  ['The carbon monoxide alarm is going off.', 'co', /carbon monoxide/],
];

async function routineAi(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fixflow-fake-ai-'));
  const script = path.join(dir, 'fake-claude.mjs');
  await writeFile(script, `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(JSON.stringify({ type: 'result', structured_output: ${JSON.stringify(ROUTINE)}, usage: { input_tokens: 10, output_tokens: 10 }, total_cost_usd: 0 })));\n`);
  const bin = path.join(dir, 'claude');
  await writeFile(bin, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  await chmod(bin, 0o755);
  const prev = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = bin;
  t.after(async () => { if (prev === undefined) delete process.env.CLAUDE_BIN; else process.env.CLAUDE_BIN = prev; await rm(dir, { recursive: true, force: true }); });
  return { provider: 'claude-cli', model: 'fake-routine-ai', effort: 'low', prompt_version: 'v2' };
}

// The stand-in AI is a shell script, so this end-to-end check runs on macOS and Linux.
test('code escalates every hazard even when the AI calls it routine', { skip: process.platform === 'win32' }, async (t) => {
  const settings = await routineAi(t);
  const control = request('The cabinet door under my sink came off its hinge.');
  await triageRequest(control, settings);
  assert.equal(control.status, 'awaiting_approval', 'the stand-in AI is used for ordinary requests');
  assert.equal(control.triage.priority, 'P4');

  for (const [text, ruleId, instructions] of HAZARDS) {
    const r = request(text);
    await triageRequest(r, settings);
    assert.equal(r.triage.issue_tag, 'cabinet_door', 'the AI answer was used');
    assert.equal(r.status, 'escalated', text);
    assert.equal(r.triage.priority, 'P1', text);
    assert.equal(r.triage.safety_critical, true, text);
    assert.ok(r.checks.safety_rule_ids.includes(ruleId), `${text}: expected rule ${ruleId}`);
    assert.ok(r.checks.escalation_reasons.some((x) => x.startsWith('Code safety net')), text);
    assert.match(r.triage.tenant_reply, instructions, `${text}: tenant gets the safety steps from code`);
  }
});

test('the code net catches hazards described without the obvious words', () => {
  for (const [text, ruleId] of HAZARDS) assert.ok(safetyScan(text).some((h) => h.id === ruleId), text);
});

test('the AI can never lower the priority of, or hold, a safety-critical case', () => {
  const lowered = enforce({ ...ROUTINE, category: 'gas', issue_tag: 'gas_smell', priority: 'P4' }, { tenantText: 'odd smell' });
  assert.equal(lowered.triage.priority, 'P1');
  assert.equal(lowered.status, 'escalated');
  const held = enforce({ ...ROUTINE, needs_followup: true, followup_questions: ['Which room?'] }, { tenantText: 'The outlet is warm and buzzing.' });
  assert.equal(held.status, 'escalated', 'a possible hazard is not left waiting for answers');
  assert.equal(held.triage.priority, 'P1');
});
