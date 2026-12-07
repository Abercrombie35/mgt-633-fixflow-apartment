// In-memory request store, persisted to results/state.json so a restart keeps the inbox.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, SIM } from './data.js';
import { DEFAULT_SETTINGS } from './triage.js';

const STATE_FILE = path.join(ROOT, 'results', 'state.json');

const state = {
  seq: 1000,
  requests: [],
  settings: { ...DEFAULT_SETTINGS },
  techLoad: {}, // extra open jobs from approvals
};

export function load() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    Object.assign(state, s);
    state.settings = { ...DEFAULT_SETTINGS, ...(s.settings || {}) };
  } catch { /* first run */ }
  return state;
}

export function save() {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  const pending = `${STATE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(pending, JSON.stringify(state, null, 1));
  fs.renameSync(pending, STATE_FILE);
}

export function nextId() {
  state.seq += 1;
  return `R-${state.seq}`;
}

export function newRequest({ unit, tenant_name, text, channel = 'portal', submitted_at, photo_note = null, photos = [], source_case_id = null }) {
  return {
    id: nextId(),
    source_case_id,
    unit: String(unit).trim(),
    tenant_name: tenant_name || '',
    submitted_at: submitted_at || SIM.now,
    channel,
    text,
    photos,
    photo_note,
    conversation: [{ role: 'tenant', text, at: submitted_at || SIM.now }],
    status: 'new',
  };
}

export default state;
