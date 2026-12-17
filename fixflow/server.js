// FixFlow server: serves the web app (public/) and the JSON API. Node 18+, one dependency (@anthropic-ai/sdk).
// The API key, if used, stays here on the server and is never sent to the browser.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT, SIM, loadData, unitInfo, unitHistory } from './src/data.js';
import state, { load, save, newRequest } from './src/store.js';
import { triageRequest } from './src/triage.js';
import { handleTenantMessage, completeRequest, markRead } from './src/followup.js';
import { detectPatterns } from './src/patterns.js';
import { apiKeyPresent, cliAvailable } from './src/llm.js';
import { runEval, listRuns, getRun, getRunRaw } from './src/eval.js';
import { voiceApi } from './src/voice.js';

const PORT = Number(process.env.PORT || 3000);
const PUBLIC = path.join(ROOT, 'public');
const UPLOADS = path.join(ROOT, 'results', 'uploads');
const PROVIDERS = ['anthropic', 'claude-cli', 'rules'];
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon' };

load();
loadData();
let CLI_OK = false;
cliAvailable().then((ok) => { CLI_OK = ok; });
const activeRuns = new Map();

function send(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 25e6) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}

function savePhotos(dataUrls = []) {
  fs.mkdirSync(UPLOADS, { recursive: true });
  const urls = [];
  const images = [];
  for (const d of dataUrls.slice(0, 3)) {
    const m = /^data:(image\/(png|jpeg|gif|webp));base64,(.+)$/.exec(d || '');
    if (!m) continue;
    const name = `${crypto.randomUUID()}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`;
    fs.writeFileSync(path.join(UPLOADS, name), Buffer.from(m[3], 'base64'));
    urls.push(`/uploads/${name}`);
    images.push(d);
  }
  return { urls, images };
}

function techLoad() {
  const load = {};
  for (const r of state.requests) if (r.work_order?.status === 'approved' && r.work_order.technician_id) load[r.work_order.technician_id] = (load[r.work_order.technician_id] || 0) + 1;
  return load;
}

function stats() {
  const open = state.requests.filter((r) => !['approved', 'rejected', 'completed'].includes(r.status));
  return {
    total: state.requests.length,
    open: open.length,
    emergencies: open.filter((r) => r.triage?.priority === 'P1').length,
    escalated: open.filter((r) => r.status === 'escalated').length,
    awaiting_approval: open.filter((r) => r.status === 'awaiting_approval').length,
    needs_info: open.filter((r) => r.status === 'needs_info').length,
    patterns: detectPatterns(state.requests).length,
    ai_cost_usd: state.requests.reduce((a, r) => a + (r.llm?.cumulative_cost_usd || 0), 0),
  };
}

// The provider that will really run: Claude Code on this machine may not be installed or logged in,
// in which case the keyword rules handle intake instead of failing every request.
function activeProvider(provider = state.settings.provider) {
  return provider === 'claude-cli' && !CLI_OK ? 'rules' : provider;
}

// Settings for triage calls, with the unavailable provider swapped out.
function liveSettings() {
  return { ...state.settings, provider: activeProvider() };
}

function publicSettings() {
  return { ...state.settings, active_provider: activeProvider(), api_key_present: apiKeyPresent(), cli_available: CLI_OK, providers: PROVIDERS };
}

// Pick the latest finished eval run whose results can pre-fill the demo inbox.
function latestRunForDemo() {
  const runs = listRuns().filter((r) => r.status === 'done');
  const s = state.settings;
  return runs.find((r) => r.provider === s.provider && r.model === s.model && r.prompt_version === (s.prompt_version || 'v2'))
    || runs.find((r) => r.provider !== 'rules' && r.prompt_version === 'v2')
    || runs[0] || null;
}

async function loadWeek() {
  const { complaints } = loadData(true);
  const run = latestRunForDemo();
  const raw = run ? getRunRaw(run.run_id) : null;
  const byCase = Object.fromEntries((raw?.results || []).filter((r) => r?.request?.triage).map((r) => [r.id, r.request]));
  state.requests = [];
  state.seq = 1000;
  for (const c of complaints) {
    const req = newRequest({ unit: c.unit, tenant_name: c.tenant_name, text: c.text, channel: c.channel, submitted_at: c.submitted_at, photo_note: c.photo_note, photos: c.photo_file ? [`/data/${c.photo_file}`] : [], source_case_id: c.id });
    const cached = byCase[c.id];
    if (cached) {
      const { id, ...rest } = cached;
      Object.assign(req, rest, { id: req.id, source_case_id: c.id, demo_from_run: run.run_id });
      if (req.work_order) req.work_order.number = `WO-26-${req.id.replace(/\D/g, '')}`;
    } else {
      await triageRequest(req, { ...state.settings, provider: 'rules' });
      req.demo_from_run = 'rules-baseline';
    }
    state.requests.push(req);
  }
  state.requests.sort((a, b) => (a.submitted_at < b.submitted_at ? 1 : -1));
  save();
  return { loaded: state.requests.length, source: run ? run.run_id : 'rules-baseline' };
}

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  const find = (id) => state.requests.find((r) => r.id === id);

  if (p.startsWith('/api/voice/')) return voiceApi(req, res, url, { readBody, send, findRequest: find });

  if (m === 'GET' && p === '/api/state') {
    const d = loadData();
    return send(res, 200, { building: { name: 'Maple Court Apartments', floors: 6, units_per_floor: 25, units: d.units.length }, now: SIM.now, week_start: SIM.weekStart, settings: publicSettings(), stats: stats() });
  }
  if (m === 'GET' && p === '/api/requests') return send(res, 200, state.requests);
  if (m === 'GET' && p === '/api/taxonomy') return send(res, 200, loadData().taxonomy);
  if (m === 'GET' && p === '/api/technicians') {
    const extra = techLoad();
    return send(res, 200, loadData().technicians.map((t) => ({ ...t, open_jobs: (t.open_jobs || 0) + (extra[t.id] || 0) })));
  }
  if (m === 'GET' && p === '/api/patterns') {
    const pats = detectPatterns(state.requests);
    return send(res, 200, pats);
  }
  let mm;
  if (m === 'GET' && (mm = /^\/api\/units\/(\w+)$/.exec(p))) {
    const u = unitInfo(mm[1]);
    if (!u) return send(res, 404, { error: 'Unknown unit' });
    return send(res, 200, { ...u, unit: u, history: unitHistory(mm[1], 100), open_requests: state.requests.filter((r) => r.unit === u.unit) });
  }
  if (m === 'GET' && (mm = /^\/api\/requests\/([\w-]+)$/.exec(p))) {
    const r = find(mm[1]);
    return r ? send(res, 200, r) : send(res, 404, { error: 'Not found' });
  }
  if (m === 'POST' && p === '/api/requests') {
    const b = await readBody(req);
    const text = String(b.text || '').trim().slice(0, 5000);
    if (!text) return send(res, 400, { error: 'Please describe the problem.' });
    if (!unitInfo(b.unit)) return send(res, 400, { error: 'Unknown unit number. Units are 101–125 through 601–625.' });
    const { urls, images } = savePhotos(b.photos);
    const r = newRequest({ unit: b.unit, tenant_name: String(b.tenant_name || '').slice(0, 100), text, channel: b.channel || 'portal', submitted_at: SIM.now, photos: urls });
    r.last_activity = SIM.now;
    await triageRequest(r, liveSettings(), { images, loadAdjust: techLoad() });
    state.requests.unshift(r);
    save();
    return send(res, 200, r);
  }
  if (m === 'POST' && (mm = /^\/api\/requests\/([\w-]+)\/reply$/.exec(p))) {
    const r = find(mm[1]);
    if (!r) return send(res, 404, { error: 'Not found' });
    const b = await readBody(req);
    const text = String(b.text || '').trim().slice(0, 5000);
    if (!text) return send(res, 400, { error: 'Empty reply' });
    await handleTenantMessage(r, text, { settings: liveSettings(), ctx: { loadAdjust: techLoad() }, now: SIM.now });
    save();
    return send(res, 200, r);
  }
  if (m === 'POST' && (mm = /^\/api\/requests\/([\w-]+)\/complete$/.exec(p))) {
    const r = find(mm[1]);
    if (!r) return send(res, 404, { error: 'Not found' });
    const b = await readBody(req);
    const err = completeRequest(r, { note: String(b.note || '').trim().slice(0, 2000), now: SIM.now });
    if (err) return send(res, 409, { error: err });
    save();
    return send(res, 200, r);
  }
  if (m === 'POST' && (mm = /^\/api\/requests\/([\w-]+)\/read$/.exec(p))) {
    const r = find(mm[1]);
    if (!r) return send(res, 404, { error: 'Not found' });
    markRead(r);
    save();
    return send(res, 200, r);
  }
  if (m === 'POST' && (mm = /^\/api\/requests\/([\w-]+)\/decision$/.exec(p))) {
    const r = find(mm[1]);
    if (!r) return send(res, 404, { error: 'Not found' });
    const b = await readBody(req);
    if (!['approve', 'reject'].includes(b.action)) return send(res, 400, { error: 'action must be approve or reject' });
    if (!r.work_order) return send(res, 400, { error: 'This request has no work order yet (waiting on tenant info).' });
    if (r.decision) return send(res, 409, { error: `Already ${r.decision.action === 'approve' ? 'approved' : 'rejected'}.` });
    if (b.action === 'reject' && r.triage?.priority === 'P1' && !String(b.note || '').trim()) return send(res, 400, { error: 'Rejecting an emergency needs a note explaining why.' });
    const edits = b.work_order || {};
    if (edits.priority !== undefined && !['P1', 'P2', 'P3', 'P4'].includes(edits.priority)) return send(res, 400, { error: 'Priority must be P1–P4.' });
    if (edits.due_by !== undefined && Number.isNaN(Date.parse(edits.due_by))) return send(res, 400, { error: 'due_by must be a date and time.' });
    const techId = b.technician_id || edits.technician_id;
    if (techId) {
      const t = loadData().techIndex[techId];
      if (!t) return send(res, 400, { error: 'Unknown technician' });
      const cat = r.work_order.category;
      const skilled = (t.primary_skills || []).includes(cat) || (t.secondary_skills || []).includes(cat);
      if (!skilled) return send(res, 400, { error: `${t.name} is not qualified for ${cat} work.` });
    }
    for (const k of ['title', 'description', 'priority', 'due_by', 'access_notes']) if (edits[k] !== undefined) r.work_order[k] = String(edits[k]).slice(0, 4000);
    if (techId) r.work_order.technician_id = techId;
    r.work_order.status = b.action === 'approve' ? 'approved' : 'rejected';
    r.status = b.action === 'approve' ? 'approved' : 'rejected';
    r.decision = { action: b.action, note: String(b.note || ''), at: SIM.now, by: 'manager', edited: Object.keys(edits).length > 0 || Boolean(techId) };
    if (b.note) r.conversation.push({ role: 'manager', text: String(b.note), at: SIM.now });
    save();
    return send(res, 200, r);
  }
  if (m === 'POST' && p === '/api/demo/load-week') return send(res, 200, await loadWeek());
  if (m === 'POST' && p === '/api/demo/reset') { state.requests = []; state.seq = 1000; save(); return send(res, 200, { ok: true }); }
  if (m === 'GET' && p === '/api/settings') return send(res, 200, publicSettings());
  if (m === 'POST' && p === '/api/settings') {
    const b = await readBody(req);
    if (b.provider && PROVIDERS.includes(b.provider)) state.settings.provider = b.provider;
    if (b.model && /^[\w.-]{3,60}$/.test(b.model)) state.settings.model = b.model;
    if (b.effort && EFFORTS.includes(b.effort)) state.settings.effort = b.effort;
    if (b.prompt_version && ['v1', 'v2'].includes(b.prompt_version)) state.settings.prompt_version = b.prompt_version;
    save();
    return send(res, 200, publicSettings());
  }
  if (m === 'GET' && p === '/api/eval/runs') {
    const runs = listRuns().map((r) => (activeRuns.has(r.run_id) ? { ...r, ...activeRuns.get(r.run_id) } : r));
    return send(res, 200, runs);
  }
  if (m === 'GET' && (mm = /^\/api\/eval\/runs\/([\w.-]+)$/.exec(p))) {
    const r = getRun(mm[1]);
    if (!r) return send(res, 404, { error: 'Not found' });
    const live = activeRuns.get(mm[1]);
    return send(res, 200, live ? { ...r, ...live, progress: { done: live.done || 0, total: live.n || r.n } } : r);
  }
  if (m === 'POST' && p === '/api/eval/run') {
    const b = await readBody(req);
    const settings = {
      provider: PROVIDERS.includes(b.provider) ? b.provider : state.settings.provider,
      model: /^[\w.-]{3,60}$/.test(b.model || '') ? b.model : state.settings.model,
      effort: EFFORTS.includes(b.effort) ? b.effort : state.settings.effort,
      prompt_version: ['v1', 'v2'].includes(b.prompt_version) ? b.prompt_version : 'v2',
    };
    if (settings.provider === 'claude-cli' && !CLI_OK) return send(res, 409, { error: 'Claude Code is not available on this machine. Choose another provider, or install and log in to Claude Code.' });
    const runId = `run-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${settings.provider}-${settings.prompt_version}`;
    activeRuns.set(runId, { status: 'running', done: 0 });
    runEval({ settings, caseIds: Array.isArray(b.case_ids) ? b.case_ids : null, runId, concurrency: settings.provider === 'rules' ? 1 : 4, onProgress: (run) => activeRuns.set(runId, { status: run.status, done: run.done, n: run.n }) })
      .then(() => activeRuns.delete(runId))
      .catch((e) => activeRuns.set(runId, { status: 'error', error: e.message }));
    return send(res, 200, { run_id: runId });
  }
  return send(res, 404, { error: 'Unknown API route' });
}

function serveStatic(res, url) {
  let rel = decodeURIComponent(url.pathname);
  let base = PUBLIC;
  if (rel.startsWith('/uploads/')) { base = UPLOADS; rel = rel.slice('/uploads'.length); }
  else if (rel.startsWith('/data/photos/')) { base = path.join(ROOT, 'data', 'photos'); rel = rel.slice('/data/photos'.length); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(base, rel));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, buf) => {
    if (err) {
      if (base === PUBLIC && !path.extname(rel)) return serveStatic(res, new URL('/index.html', 'http://x'));
      res.writeHead(404); return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return serveStatic(res, url);
  } catch (e) {
    if (e instanceof URIError || /Invalid JSON|Body too large/.test(e.message)) return send(res, 400, { error: e.message });
    console.error(e);
    return send(res, 500, { error: e.message || 'Server error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const s = state.settings;
  console.log(`\nFixFlow is running at http://localhost:${PORT}`);
  console.log(`AI provider: ${s.provider} · model: ${s.model} · effort: ${s.effort}${s.provider === 'anthropic' && !apiKeyPresent() ? '  (no ANTHROPIC_API_KEY set — switch provider in Settings)' : ''}\n`);
});
