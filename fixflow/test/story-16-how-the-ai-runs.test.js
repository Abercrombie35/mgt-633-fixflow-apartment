// Story 16 [2 SP]: Decide and document how the AI runs inside the app.
// The API key is read on the server and never reaches the browser or the repository. The online
// demo (Vercel) has no AI connected, so it triages new requests with the keyword rules; opened
// inside the Claude app, the same page uses Claude on the viewer's account. The README says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers/server.js';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Built from pieces so this file never contains anything that looks like a real key.
const FAKE_KEY = ['sk', 'ant', 'fixflow', 'test', 'only'].join('-') + 'Q'.repeat(32);
const KEY_PATTERN = /sk-ant-[A-Za-z0-9_-]{20,}/;
const GAS = 'I smell gas in my kitchen near the stove.';
const CABINET = 'The cabinet door under my sink came off its hinge.';
const ROUTINE = { needs_followup: false, followup_questions: [], category: 'interior', issue_tag: 'cabinet_door', secondary_tags: [], priority: 'P4', guideline_ref: '', safety_critical: false, safety_reasons: [], confidence: 0.95, summary: 'Cabinet door off its hinge', reasoning: 'Nothing urgent.', tenant_reply: 'Thanks, we will schedule a visit.', injection_suspected: false };

test('the API key stays on the server: no response sends it to the browser', async (t) => {
  const app = await startServer(t, { env: { ANTHROPIC_API_KEY: FAKE_KEY } });
  const settings = await app.get('/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.body.api_key_present, true, 'the server sees the key');

  const created = await app.post('/api/requests', { unit: '304', tenant_name: 'Test Tenant', text: CABINET });
  assert.equal(created.status, 200);
  const responses = [settings, created];
  for (const route of ['/api/state', '/api/requests', '/api/technicians', '/', '/app.js']) responses.push(await app.get(route));
  for (const r of responses) {
    const text = Buffer.isBuffer(r.body) ? r.body.toString('utf8') : JSON.stringify(r.body);
    assert.ok(!text.includes(FAKE_KEY), 'a response contains the API key');
    assert.ok(!KEY_PATTERN.test(text), 'a response contains something that looks like an API key');
  }
});

test('no API key or .env file is committed', async (t) => {
  let top;
  try { top = (await run('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT })).stdout.trim(); } catch { return t.skip('not a git checkout'); }
  const files = (await run('git', ['ls-files', '-z'], { cwd: top, maxBuffer: 16 * 1024 * 1024 })).stdout.split('\0').filter(Boolean);
  assert.ok(files.length > 50, 'git lists the repository files');
  const envFiles = files.filter((f) => /^\.env(\..+)?$/.test(path.basename(f)) && !f.endsWith('.env.example'));
  assert.deepEqual(envFiles, [], '.env files must not be committed');
  const ignored = (await readFile(path.join(ROOT, '.gitignore'), 'utf8')).split(/\r?\n/).map((l) => l.trim());
  assert.ok(ignored.includes('.env'), 'fixflow/.gitignore keeps .env out of git');

  const withKey = [];
  for (const f of files) {
    if (/\.(png|jpe?g|gif|webp|ico|zip|pdf)$/i.test(f)) continue;
    const full = path.join(top, f);
    if (!statSync(full, { throwIfNoEntry: false })?.isFile()) continue;
    if (KEY_PATTERN.test(await readFile(full, 'utf8'))) withKey.push(f);
  }
  assert.deepEqual(withKey, [], 'files that contain something that looks like an Anthropic API key');
});

// Builds the online demo into a temp folder and loads its in-page API (the first <script>) in a
// sandbox that stands in for the browser. `claude` stands in for the Claude app's runtime.
async function buildDemo(t) {
  const out = await mkdtemp(path.join(os.tmpdir(), 'fixflow-web-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  await run(process.execPath, ['web/build.mjs', out], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  return { html: await readFile(path.join(out, 'index.html'), 'utf8'), data: await readFile(path.join(out, 'data.json'), 'utf8') };
}

function openDemo({ html, data }, claude) {
  const shim = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const store = new Map();
  const window = { fetch: async (url) => { if (url === 'data.json') return new Response(data); throw new Error(`unexpected request: ${url}`); } };
  const sandbox = {
    window, location: { href: 'https://demo.test/' }, console, setTimeout, clearTimeout, Response, URL, Blob, atob, crypto, TextEncoder, structuredClone,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  };
  if (claude) sandbox.claude = claude;
  vm.createContext(sandbox);
  vm.runInContext(shim, sandbox);
  const call = async (route, body) => {
    const res = await window.fetch(route, body ? { method: 'POST', body: JSON.stringify(body) } : {});
    return { status: res.status, body: JSON.parse(JSON.stringify(await res.json())) };
  };
  return { get: (route) => call(route), post: (route, body) => call(route, body) };
}

test('online demo: no API key or SDK in the page, and the banner says no AI is connected', async (t) => {
  const { html } = await buildDemo(t);
  assert.ok(!html.includes('api.anthropic.com'), 'the Anthropic SDK must not be bundled into the page');
  assert.ok(!KEY_PATTERN.test(html), 'the page contains something that looks like an API key');
  const banner = /<div class="demo-banner"[\s\S]*?<\/span>/.exec(html)?.[0] || '';
  assert.match(banner, /No AI is connected here/);
  assert.match(banner, /keyword rules/);
  assert.match(banner, /inside the Claude app/);
});

test('online demo without Claude (Vercel): new requests are triaged by the keyword rules', async (t) => {
  const demo = openDemo(await buildDemo(t));
  const settings = await demo.get('/api/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.body.demo, true);
  assert.equal(settings.body.claude_available, false);
  assert.equal(settings.body.api_key_present, false);
  assert.equal(settings.body.provider, 'rules', 'with no AI connected the page switches to the keyword rules');

  const gas = await demo.post('/api/requests', { unit: '304', tenant_name: 'Test Tenant', text: GAS });
  assert.equal(gas.status, 200, JSON.stringify(gas.body));
  assert.equal(gas.body.llm.provider, 'rules');
  assert.equal(gas.body.llm.model, 'keyword-rules');
  assert.equal(gas.body.triage.priority, 'P1', 'the safety net still runs in the online demo');
  assert.equal(gas.body.status, 'escalated');

  const cabinet = await demo.post('/api/requests', { unit: '304', tenant_name: 'Test Tenant', text: CABINET });
  assert.equal(cabinet.status, 200, JSON.stringify(cabinet.body));
  assert.equal(cabinet.body.llm.model, 'keyword-rules');
  if (cabinet.body.work_order) assert.equal(cabinet.body.work_order.status, 'draft', 'nothing is dispatched without the manager');
});

test('online demo inside the Claude app: new requests use Claude on the viewer\'s account', async (t) => {
  const prompts = [];
  const claude = { use: async (cap) => (cap === 'sample' ? { json: async (prompt) => { prompts.push(prompt); return { ...ROUTINE }; } } : null) };
  const demo = openDemo(await buildDemo(t), claude);
  const settings = await demo.get('/api/settings');
  assert.equal(settings.body.claude_available, true);
  assert.equal(settings.body.provider, 'claude-page');
  assert.equal(settings.body.api_key_present, false, 'no API key is used in the page');

  const r = await demo.post('/api/requests', { unit: '304', tenant_name: 'Test Tenant', text: CABINET });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.llm.model, 'Claude (your account)');
  assert.equal(r.body.triage.issue_tag, 'cabinet_door', 'the Claude answer was used');
  assert.equal(prompts.length, 1);
  assert.ok(prompts[0].includes(CABINET), 'the tenant text was sent to Claude');
});

test('the README explains the setup, the choice, and that the Vercel demo has no live AI', async () => {
  const readme = await readFile(path.join(ROOT, 'README.md'), 'utf8');
  const rootCopy = path.join(ROOT, '..', 'README.md');
  if (existsSync(rootCopy)) assert.equal(await readFile(rootCopy, 'utf8'), readme, 'the two READMEs must stay identical');
  assert.match(readme, /### Choose how the AI runs/);
  assert.match(readme, /ANTHROPIC_API_KEY/);
  assert.match(readme, /never sent to the browser/);
  assert.match(readme, /What we chose and why/);
  const online = readme.slice(readme.indexOf('### Online demo'), readme.indexOf('### Choose how the AI runs'));
  assert.match(online, /On Vercel/);
  assert.match(online, /no AI is connected/);
  assert.match(online, /keyword rules/);
});
