// Browser build: answers the app's /api/* calls inside the page, so the same front end
// (public/app.js) runs without the Node server. Triage uses the same pipeline code
// (src/triage.js, rules.js, technicians.js, patterns.js); the model call goes through
// the viewer's Claude account. The inbox starts from the recorded final eval run.
import { SIM, loadData, unitInfo, unitHistory } from './data-browser.js';
import { triageRequest } from '../src/triage.js';
import { detectPatterns } from '../src/patterns.js';
import { getSample } from './llm-browser.js';
import { handleTenantMessage, completeRequest, markRead } from '../src/followup.js';
import { validatePhotoUploads } from '../src/photos.js';

const STORE_KEY = 'fixflow-demo-v1';
const PROVIDERS = ['claude-page', 'rules'];
let ready;
const pendingReplies = new Set();
let pendingIntakes = 0;
const state = { seq: 2000, requests: [], settings: { provider: 'claude-page', model: 'Claude (your account)', effort: 'low', prompt_version: 'v2' } };

function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify({ seq: state.seq, requests: state.requests.filter((r) => !r.recorded), decided: decidedMap(), settings: state.settings, showWeek: state.showWeek })); } catch { /* storage is optional */ }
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
      state.showWeek = s.showWeek !== false;
      if (!state.showWeek) state.requests = [];
      state.seq = s.seq || state.seq;
      state.settings = { ...state.settings, ...(s.settings || {}) };
      for (const r of state.requests) if (s.decided?.[r.id]) Object.assign(r, s.decided[r.id]);
      state.requests = [...(s.requests || []), ...state.requests];
    }
  } catch { /* ignore */ }
}

function techLoad() {
  const load = {};
  for (const r of state.requests) if (r.work_order?.status === 'approved' && r.work_order.technician_id) load[r.work_order.technician_id] = (load[r.work_order.technician_id] || 0) + 1;
  return load;
}

function stats() {
  const open = state.requests.filter((r) => !['approved', 'rejected', 'completed'].includes(r.status));
  return {
    total: state.requests.length, open: open.length,
    emergencies: open.filter((r) => r.triage?.priority === 'P1').length,
    escalated: open.filter((r) => r.status === 'escalated').length,
    awaiting_approval: open.filter((r) => r.status === 'awaiting_approval').length,
    needs_info: open.filter((r) => r.status === 'needs_info').length,
    patterns: detectPatterns(state.requests).length,
  };
}

let sampleOk = null;
function publicSettings() {
  return { ...state.settings, api_key_present: false, cli_available: false, claude_available: sampleOk, providers: PROVIDERS, demo: true };
}

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

function newRequest({ unit, tenant_name, text, channel = 'portal', photos = [] }) {
  state.seq += 1;
  return { id: `R-${state.seq}`, source_case_id: null, unit: String(unit).trim(), tenant_name: tenant_name || '', submitted_at: SIM.now, channel, text, photos, photo_note: null, conversation: [{ role: 'tenant', text, at: SIM.now }], status: 'new', last_activity: SIM.now };
}

async function route(method, path, body) {
  const D = globalThis.__FF_DATA__;
  const find = (id) => { const r = state.requests.find((x) => x.id === id); if (r && method === 'POST') r.touched = true; return r; };
  const checkPending = (r) => { if (pendingReplies.has(r.id)) throw new HttpError(409, 'This request is being updated. Try again in a moment.'); };
  let m;
  if (method === 'GET' && path === '/api/state') return { building: { name: 'Maple Court Apartments', floors: 6, units_per_floor: 25, units: 150 }, now: SIM.now, week_start: SIM.weekStart, settings: publicSettings(), stats: stats() };
  if (method === 'GET' && path === '/api/requests') return state.requests;
  if (method === 'GET' && path === '/api/taxonomy') return loadData().taxonomy;
  if (method === 'GET' && path === '/api/technicians') { const extra = techLoad(); return loadData().technicians.map((t) => ({ ...t, open_jobs: (t.open_jobs || 0) + (extra[t.id] || 0) })); }
  if (method === 'GET' && path === '/api/patterns') return detectPatterns(state.requests);
  if (method === 'GET' && (m = /^\/api\/units\/(\w+)$/.exec(path))) {
    const u = unitInfo(m[1]);
    if (!u) throw new HttpError(404, 'Unknown unit');
    return { ...u, unit: u, history: unitHistory(m[1], 100), open_requests: state.requests.filter((r) => r.unit === u.unit) };
  }
  if (method === 'GET' && (m = /^\/api\/requests\/([\w-]+)$/.exec(path))) { const r = find(m[1]); if (!r) throw new HttpError(404, 'Not found'); return r; }
  if (method === 'POST' && path === '/api/requests') {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw new HttpError(400, 'Please describe the problem.');
    if (text.length > 5000) throw new HttpError(400, 'Keep your request within 5,000 characters.');
    if (!unitInfo(body.unit)) throw new HttpError(400, 'Unknown unit number. Units are 101–125 through 601–625.');
    const photos = validatePhotoUploads(body.photos).map((photo) => photo.url);
    const r = newRequest({ unit: body.unit, tenant_name: typeof body.tenant_name === 'string' ? body.tenant_name.trim().slice(0, 100) : '', text, channel: typeof body.channel === 'string' ? body.channel : 'portal', photos });
    pendingIntakes++;
    try {
      await triageRequest(r, providerSettings(), { images: photos, loadAdjust: techLoad() });
      state.requests.unshift(r);
      save();
    } finally { pendingIntakes--; }
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/reply$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    checkPending(r);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text) throw new HttpError(400, 'Empty reply');
    if (text.length > 5000) throw new HttpError(400, 'Keep your reply within 5,000 characters.');
    pendingReplies.add(r.id);
    try {
      await handleTenantMessage(r, text, { settings: providerSettings(), ctx: { loadAdjust: techLoad(), images: r.photos || [] }, now: SIM.now });
      save();
    } finally { pendingReplies.delete(r.id); }
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/complete$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    checkPending(r);
    const err = completeRequest(r, { note: String(body.note || '').trim().slice(0, 2000), now: SIM.now });
    if (err) throw new HttpError(409, err);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/read$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    checkPending(r);
    markRead(r);
    save();
    return r;
  }
  if (method === 'POST' && (m = /^\/api\/requests\/([\w-]+)\/decision$/.exec(path))) {
    const r = find(m[1]);
    if (!r) throw new HttpError(404, 'Not found');
    checkPending(r);
    if (!['approve', 'reject'].includes(body.action)) throw new HttpError(400, 'action must be approve or reject');
    if (!r.work_order) throw new HttpError(400, 'This request has no work order yet (waiting on tenant info).');
    if (r.decision) throw new HttpError(409, `Already ${r.decision.action === 'approve' ? 'approved' : 'rejected'}.`);
    if (body.action === 'reject' && r.triage?.priority === 'P1' && !String(body.note || '').trim()) throw new HttpError(400, 'Rejecting an emergency needs a note explaining why.');
    const edits = body.work_order || {};
    if (edits.priority !== undefined && !['P1', 'P2', 'P3', 'P4'].includes(edits.priority)) throw new HttpError(400, 'Priority must be P1–P4.');
    if (edits.due_by !== undefined && Number.isNaN(Date.parse(edits.due_by))) throw new HttpError(400, 'due_by must be a date and time.');
    const techId = body.technician_id || edits.technician_id;
    if (techId) {
      const index = loadData().techIndex;
      const t = typeof techId === 'string' && Object.hasOwn(index, techId) && index[techId];
      if (!t) throw new HttpError(400, 'Unknown technician');
      const cat = r.work_order.category;
      if (!(t.primary_skills || []).includes(cat) && !(t.secondary_skills || []).includes(cat)) throw new HttpError(400, `${t.name} is not qualified for ${cat} work.`);
    }
    r.work_order = { ...r.work_order };
    for (const k of ['title', 'description', 'priority', 'due_by', 'access_notes']) if (edits[k] !== undefined) r.work_order[k] = String(edits[k]).slice(0, 4000);
    if (techId) r.work_order.technician_id = techId;
    r.work_order.status = body.action === 'approve' ? 'approved' : 'rejected';
    r.status = body.action === 'approve' ? 'approved' : 'rejected';
    r.decision = { action: body.action, note: String(body.note || ''), at: SIM.now, by: 'manager' };
    if (body.note) r.conversation = [...r.conversation, { role: 'manager', text: String(body.note), at: SIM.now }];
    save();
    return r;
  }
  if (method === 'POST' && path === '/api/demo/load-week') {
    if (pendingIntakes || pendingReplies.size) throw new HttpError(409, 'Requests are being updated. Try again in a moment.');
    state.requests = [...state.requests.filter((r) => !r.recorded), ...freshWeek()];
    state.showWeek = true;
    save();
    return { loaded: D.week.length, source: 'Recorded evaluation' };
  }
  if (method === 'POST' && path === '/api/demo/reset') {
    if (pendingIntakes || pendingReplies.size) throw new HttpError(409, 'Requests are being updated. Try again in a moment.');
    state.requests = [];
    state.showWeek = false;
    save();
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
  const orig = window.__ff_origFetch;
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const u = new URL(url, location.href);
    if (!u.pathname.startsWith('/api/') && !url.startsWith('/api/')) return orig(input, init);
    const path = url.startsWith('/api/') ? url.split('?')[0] : u.pathname;
    try {
      await ready;
      let body;
      try { body = init.body ? JSON.parse(init.body) : {}; }
      catch { throw new HttpError(400, 'Expected a JSON object.'); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'Expected a JSON object.');
      const data = await route((init.method || 'GET').toUpperCase(), path, body);
      return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: e.message || 'Error' }), { status: e.code || 500, headers: { 'Content-Type': 'application/json' } });
    }
  };
}
