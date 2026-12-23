// A stand-in "AI" for tests: plugged in through the Claude CLI provider (CLAUDE_BIN), it always
// answers with the given triage JSON, whatever the request says. Lets a test show what CODE does
// when the AI gets it wrong. The stand-in is a shell script, so tests using it run on macOS and Linux.
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const FAKE_AI_SUPPORTED = process.platform !== 'win32';

export async function useFakeAi(t, output, extra = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'fixflow-fake-ai-'));
  const script = path.join(dir, 'fake-claude.mjs');
  const reply = { type: 'result', structured_output: output, usage: { input_tokens: 10, output_tokens: 10 }, total_cost_usd: 0, ...extra };
  await writeFile(script, `process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(${JSON.stringify(JSON.stringify(reply))}));\n`);
  const bin = path.join(dir, 'claude');
  await writeFile(bin, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  await chmod(bin, 0o755);
  const prev = process.env.CLAUDE_BIN;
  process.env.CLAUDE_BIN = bin;
  t.after(async () => {
    if (prev === undefined) delete process.env.CLAUDE_BIN; else process.env.CLAUDE_BIN = prev;
    await rm(dir, { recursive: true, force: true });
  });
  return { provider: 'claude-cli', model: 'fake-ai', effort: 'low', prompt_version: 'v2' };
}
