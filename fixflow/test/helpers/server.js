// Starts a private copy of the FixFlow server for a test, with the no-AI rules provider.
// `env` adds or overrides environment variables for that server (for example a fake API key).
// `runs` copies those recorded test-bench runs (results/runs/<id>.json) into the copy, for "Load this week".
// The copy lives in a temp folder, so the test never touches results/state.json or uploads.
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

export async function startServer(t, { env = {}, runs = [] } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'fixflow-test-'));
  await Promise.all(['server.js', 'package.json', 'src', 'data', 'public'].map((p) => cp(path.join(ROOT, p), path.join(root, p), { recursive: true })));
  await symlink(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'junction').catch(() => {});
  for (const id of runs) await cp(path.join(ROOT, 'results', 'runs', `${id}.json`), path.join(root, 'results', 'runs', `${id}.json`));
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port), FIXFLOW_PROVIDER: 'rules', ANTHROPIC_API_KEY: '', CLAUDE_BIN: path.join(root, 'no-claude-cli'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    child.kill();
    await new Promise((r) => (child.exitCode !== null ? r() : child.once('exit', r)));
    await rm(root, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 15000);
    child.stdout.on('data', (d) => { out += d; if (out.includes('FixFlow is running')) { clearTimeout(timer); resolve(); } });
    child.stderr.on('data', (d) => { out += d; });
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`server exited with code ${code}:\n${out}`)); });
  });

  const base = `http://127.0.0.1:${port}`;
  async function call(route, init) {
    const res = await fetch(base + route, init);
    const type = res.headers.get('content-type') || '';
    const body = type.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, type, body };
  }
  return {
    get: (route) => call(route),
    post: (route, body) => call(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  };
}
