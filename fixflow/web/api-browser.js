// Browser build: answers the app's /api/* calls inside the page, so the same front end
// (public/app.js) runs without the Node server. Triage uses the same pipeline code
// (src/triage.js, rules.js, technicians.js, patterns.js); the model call goes through
// the viewer's Claude account. The inbox starts from the recorded final eval run.
import { SIM, loadData, unitInfo, unitHistory } from './data-browser.js';
import { triageRequest } from '../src/triage.js';
import { detectPatterns } from '../src/patterns.js';
import { getSample } from './llm-browser.js';
import { handleTenantMessage, completeRequest, markRead, applyDecision, reopenRequest } from '../src/followup.js';

const STORE_KEY = 'fixflow-demo-v1';
const PROVIDERS = ['claude-page', 'rules'];
let ready;
const state = { seq: 2000, requests: [], settings: { provider: 'claude-page', model: 'Claude (your account)', effort: 'low', prompt_version: 'v2' } };

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ seq: state.seq, requests: state.requests.filter((r) => !r.recorded), decided: decidedMap(), settings: state.settings })); } catch { /* storage is optional */ }
}
function decidedMap() {
  const m = {};
  for (const r of state.requests) if (r.recorded && r.touched) m[r.id] = { ...r };
  return m;
}
function freshWeek() {
  const D = globalThis.__FF_DATA__;
  return JSON.parse(JSON.stringify(D.week)).map((r) => ({ ...r, recorded: true }));
}
function restore() {
  state.requests = freshWeek();
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (s) {
      state.seq = s.seq || state.seq;
      state.settings = { ...state.settings, ...(s.settings || {}) };
      for (const r of state.requests) if (s.decided?.[r.id]) Object.assign(r, s.decided[r.id]);
      state.requests = [...(s.requests || []), ...state.requests];
    }
  } catch { /* ignore */ }
}

function techLoad(list = state.requests) {
  const load = {};
  for (const r of list) if (r.work_order?.status === 'approved' && r.work_order.technician_id) load[r.work_order.technician_id] = (load[r.work_order.technician_id] || 0) + 1;
  return load;
}

function stats(list = state.requests) {
  const open = list.filter((r) => !['approved', 'rejected', 'completed'].includes(r.status));
  return {
    total: list.length, open: open.length,
    emergencies: open.filter((r) => r.triage?.priority === 'P1').length,
    escalated: open.filter((r) => r.status === 'escalated').length,
    awaiting_approval: open.filter((r) => r.status === 'awaiting_approval').length,
    needs_info: open.filter((r) => r.status === 'needs_info').length,
    patterns: detectPatterns(list).length,
  };
}

let sampleOk = null;
function publicSettings() {
  return { ...state.settings, api_key_present: false, cli_available: false, claude_available: sampleOk, providers: PROVIDERS, demo: true, live: isLive(), live_manager: isLive() && Boolean(passcode()) };
}

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

// ---- Live tickets ----
// When the site's Vercel function (api/tickets.js) is set up, new tenant requests become live tickets
// (GitHub issues, triaged by code at once and by Claude in a GitHub Action). Tenants reach their tickets
// by unit number; the manager signs in with the manager passcode (kept for this browser tab only).
// Without the function, everything below stays off and the page works as before.
const PASS_KEY = 'fixflow-manager-passcode';
let liveInfo = null;
let liveReady = Promise.resolve(null);
const liveSeen = new Map(); // id -> latest copy of a live ticket seen in this tab (for its unit)
function passcode() { try { return sessionStorage.getItem(PASS_KEY) || ''; } catch { return ''; } }
function setPasscode(v) { try { if (v) sessionStorage.setItem(PASS_KEY, v); else sessionStorage.removeItem(PASS_KEY); } catch { /* optional */ } }
function rememberedUnit() { try { return localStorage.getItem('fixflow-tenant-unit') || ''; } catch { return ''; } }
const isLive = () => Boolean(liveInfo?.live);
const isLiveId = (id) => /^GH-\d+$/.test(String(id));

async function liveCall(method, op, { query = {}, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (passcode()) headers['x-fixflow-manager'] = passcode();
  const res = await window.__ff_origFetch(`/api/tickets?${new URLSearchParams({ op, ...query })}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status, data.error || `Live tickets: error ${res.status}`);
  const keep = (r) => { if (r && isLiveId(r.id)) liveSeen.set(r.id, r); return r; };
  return Array.isArray(data) ? data.map(keep) : keep(data);
}

// A manager action on a live ticket: ask for the passcode once if needed.
async function managerCall(method, op, opts) {
  try {
    return await liveCall(method, op, opts);
  } catch (e) {
    if (e.code !== 401) throw e;
    const entered = typeof window.prompt === 'function' ? window.prompt('Manager passcode for live tickets') : null;
    if (!entered || !entered.trim()) throw new HttpError(401, 'The manager passcode is needed for live tickets.');
    setPasscode(entered.trim());
    try { return await liveCall(method, op, opts); } catch (e2) { if (e2.code === 401) setPasscode(''); throw e2; }
  }
}

async function liveForManager() {
  if (!isLive() || !passcode()) return [];
  try { return await liveCall('GET', 'list'); } catch (e) { if (e.code === 401) setPasscode(''); return []; }
}
async function allRequests() { return [...(await liveForManager()), ...state.requests]; }

async function liveRoute(method, path, body) {
  let m;
  if (method === 'POST' && path === '/api/requests') {
    return liveCall('POST', 'create', { body: { unit: body.unit, tenant_name: body.tenant_name, text: body.text, channel: body.channel || 'portal' } });
  }
  if (!(m = /^\/api\/requests\/(GH-\d+)(?:\/(reply|decision|complete|read|reopen))?$/.exec(path))) return undefined;
  const [, id, action] = m;
  const unit = liveSeen.get(id)?.unit || rememberedUnit();
  if (method === 'GET' && !action) return liveCall('GET', 'get', { query: unit ? { id, unit } : { id } });
  if (method === 'POST' && action === 'reply') return liveCall('POST', 'reply', { body: { id, unit, text: body.text } });
  if (method === 'POST' && action) return managerCall('POST', action, { body: { ...body, id } });
  return undefined;
}

function showLiveBanner() {
  if (typeof document === 'undefined') return;
  const span = document.querySelector('.demo-banner span');
  if (!span) return;
  span.textContent = '';
  const strong = document.createElement('strong');
  strong.textContent = 'Live demo.';
  span.append(strong, ' Requests you send from the Tenant app are saved as tickets: code answers at once with any safety steps, and Claude triages them in the cloud within about a minute. The week’s 120 requests and the Test bench are recorded results. Class project for a made-up building: in a real emergency, call 911. ');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'link small';
  btn.textContent = passcode() ? 'Manager: signed in (sign out)' : 'Manager sign-in';
  btn.addEventListener('click', async () => {
    if (passcode()) { setPasscode(''); location.reload(); return; }
    const entered = window.prompt('Manager passcode');
    if (!entered || !entered.trim()) return;
    setPasscode(entered.trim());
    try { await liveCall('POST', 'login'); location.reload(); } catch (e) { setPasscode(''); window.alert(e.code === 401 ? 'That passcode is not right.' : e.message); }
  });
  span.append(btn);
}

function newRequest({ unit, tenant_name, text, channel = 'portal', photos = [] }) {
  state.seq += 1;
  return { id: `R-${state.seq}`, source_case_id: null, unit: String(unit).trim(), tenant_name: tenant_name || '', submitted_at: SIM.now, channel, text, photos, photo_note: null, conversation: [{ role: 'tenant', text, at: SIM.now }], status: 'new', last_activity: SIM.now };
}

async function route(method, path, body) {
  const D = globalThis.__FF_DATA__;
  const find = (id) => { const r = state.requests.find((x) => x.id === id); if (r && method === 'POST') r.touched = true; return r; };
  let m;
  if (isLive()) {
    const handled = await liveRoute(method, path, body);
    if (handled !== undefined) return handled;
  }
  if (method === 'GET' && path === '/api/state') return { building: { name: 'Maple Court Apartments', floors: 6, units_per_floor: 25, units: 150 }, now: SIM.now, week_start: SIM.weekStart, settings: publicSettings(), stats: stats(await allRequests()) };
  if (method === 'GET' && path === '/api/requests') return allRequests();
  if (method === 'GET' && path === '/api/taxonomy') return loadData().taxonomy;
  if (method === 'GET' && path === '/api/technicians') { const extra = techLoad(await allRequests()); return loadData().technicians.map((t) => ({ ...t, open_jobs: (t.open_jobs || 0) + (extra[t.id] || 0) })); }
  if (method === 'GET' && path === '/api/patterns') return detectPatterns(await allRequests());
  if (method === 'GET' && (m = /^\/api\/units\/(\w+)$/.exec(path))) {
    const u = unitInfo(m[1]);
    if (!u) throw new HttpError(404, 'Unknown unit');
    const liveMine = isLive() ? await liveCall('GET', 'unit', { query: { unit: u.unit } }).catch(() => []) : [];
    return { ...u, unit: u, history: unitHistory(m[1], 100), open_requests: [...liveMine, ...state.requests.filter((r) => r.unit === u.unit)] };
  }
  if (method === 'GET' && (m = /^\/api\/requests\/([\w-]+)$/.exec(path))) { const r = find(m[1]); if (!r) throw new HttpError(404, 'Not found'); return r; }
  if (method === 'POST' && path === '/api/requests') {
    const text = String(body.text || '').trim().slice(0, 5000);
    if (!text) throw new HttpError(400, 'Please describe the problem.');
    if (!unitInfo(body.unit)) throw new HttpError(400, 'Unknown unit number. Units are 101–125 through 601–625.');
    const photos = (Array.isArray(body.photos) ? body.photos : []).filter((p) => /^data:image\/(png|jpeg|gif|webp);base64,/.test(p)).slice(0, 3);
    const r = newRequest({ unit: body.unit, tenant_name: String(body.tenant_name || '').slice(0, 100), text, channel: body.channel || 'portal', photos });
    await triageRequest(r, providerSettings(), { images: photos, loadAdjust: techLoad() });
    state.requests.unshift(r);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/reply$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    const text = String(body.text || '').trim().slice(0, 5000);
    if (!text) throw new HttpError(400, 'Empty reply');
    await handleTenantMessage(r, text, { settings: providerSettings(), ctx: { loadAdjust: techLoad() }, now: SIM.now });
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/complete$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    const err = completeRequest(r, { note: String(body.note || '').trim().slice(0, 2000), now: SIM.now });
    if (err) throw new HttpError(409, err);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/read$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    markRead(r);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/reopen$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    const err = await reopenRequest(r, { note: body.note, now: SIM.now, settings: providerSettings(), ctx: { loadAdjust: techLoad() } });
    if (err) throw new HttpError(err.code, err.error);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/decision$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    const err = applyDecision(r, body, SIM.now);
    if (err) throw new HttpError(err.code, err.error);
    save();
    return r;
  }
  if (method === 'POST' && path === '/api/demo/load-week') {
    state.requests = [...state.requests.filter((r) => !r.recorded), ...freshWeek()];
    save();
    return { loaded: 50, source: 'opus55-low-v2-final (recorded)' };
  }
  if (method === 'POST' && path === '/api/demo/reset') {
    state.requests = [];
    try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
    return { ok: true };
  }
  if (method === 'GET' && path === '/api/settings') return publicSettings();
  if (method === 'POST' && path === '/api/settings') {
    if (PROVIDERS.includes(body.provider)) state.settings.provider = body.provider;
    if (['low', 'medium', 'high'].includes(body.effort)) state.settings.effort = body.effort;
    save();
    return publicSettings();
  }
  if (method === 'GET' && path === '/api/eval/runs') return D.runs;
  if (method === 'GET' && (m = /^\/api\/eval\/runs\/([\w.-]+)$/.exec(path))) { const r = D.runDetails[m[1]]; if (!r) throw new HttpError(404, 'Not found'); return r; }
  if (method === 'POST' && path === '/api/eval/run') throw new HttpError(400, 'New evaluation runs need the full version on your laptop (npm run eval). This page shows the recorded runs.');
  throw new HttpError(404, 'Unknown API route');
}

function providerSettings() {
  const s = state.settings;
  return { provider: s.provider === 'rules' ? 'rules' : 'claude-page', model: s.provider === 'rules' ? 'keyword-rules' : 'Claude (your account)', effort: s.effort || 'low', prompt_version: 'v2' };
}

export function install() {
  window.__ff_origFetch = window.__ff_origFetch || window.fetch.bind(window);
  ready = (async () => {
    const res = await window.__ff_origFetch('data.json');
    globalThis.__FF_DATA__ = await res.json();
    loadData(true);
    restore();
  })();
  getSample().then((s) => { sampleOk = Boolean(s); if (!s && state.settings.provider !== 'rules') state.settings.provider = 'rules'; });
  liveReady = window.__ff_origFetch('/api/tickets?op=status')
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((info) => { liveInfo = info && info.live ? info : null; if (liveInfo) showLiveBanner(); return liveInfo; });
  const orig = window.__ff_origFetch;
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith('/api/') && !url.startsWith('/api/')) return orig(input, init);
    const path = url.startsWith('/api/') ? url.split('?')[0] : u.pathname;
    try {
      await ready;
      await liveReady;
      const body = init.body ? JSON.parse(init.body) : {};
      const data = await route((init.method || 'GET').toUpperCase(), path, body);
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message || 'Error' }), { status: e.code || 500, headers: { 'Content-Type': 'application/json' } });
    }
  };
}
