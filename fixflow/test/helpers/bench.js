// Runs the real test bench command (eval/run_eval.js) in a temp copy of the app, so a test never
// writes into results/runs. Returns the saved run (JSON) and its report table (Markdown).
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function runBench(t, args = ['--provider', 'rules']) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'fixflow-bench-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await Promise.all(['src', 'data', 'eval', 'package.json'].map((p) => cp(path.join(ROOT, p), path.join(root, p), { recursive: true })));
  await symlink(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'junction').catch(() => {});
  const id = 'bench-test';
  await promisify(execFile)(process.execPath, ['eval/run_eval.js', ...args, '--id', id], { cwd: root, env: { ...process.env, ANTHROPIC_API_KEY: '' } });
  const dir = path.join(root, 'results', 'runs');
  return {
    run: JSON.parse(await readFile(path.join(dir, `${id}.json`), 'utf8')),
    report: await readFile(path.join(dir, `${id}.md`), 'utf8'),
  };
}

/** The latest recorded full AI run named *-final (the one the report and the live demo use). */
export async function finalRun() {
  const { listRuns, getRunRaw } = await import('../../src/eval.js');
  const { loadData } = await import('../../src/data.js');
  const total = loadData().complaints.length;
  const run = listRuns()
    .filter((r) => r.status === 'done' && /final$/.test(r.run_id) && r.provider !== 'rules' && r.n >= total)
    .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))[0];
  if (!run) throw new Error('no recorded final run in results/runs');
  return getRunRaw(run.run_id);
}
