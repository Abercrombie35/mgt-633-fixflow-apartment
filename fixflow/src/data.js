// Loads the synthetic building data (data/*.json) once and offers lookups.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.join(ROOT, 'data');

export const SIM = {
  tz: 'America/New_York',
  offset: '-05:00',
  weekStart: '2026-12-07T00:00:00-05:00',
  now: '2026-12-11T17:00:00-05:00',
};

function readJson(name, fallback) {
  const p = path.join(DATA_DIR, name);
  if (!fs.existsSync(p)) return fallback;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function readText(name, fallback = '') {
  const p = path.join(DATA_DIR, name);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : fallback;
}

let cache = null;

export function loadData(force = false) {
  if (cache && !force) return cache;
  const taxonomy = readJson('taxonomy.json', { priorities: [], categories: [] });
  const units = readJson('units.json', []);
  const technicians = readJson('technicians.json', []);
  const history = readJson('repair_history.json', []);
  const complaints = readJson('complaints.json', []);
  const answerKey = readJson('answer_key.json', []);
  const patternsRaw = readJson('patterns.json', []);
  const patterns = Array.isArray(patternsRaw) ? patternsRaw : (patternsRaw.patterns || []);
  const decoys = Array.isArray(patternsRaw) ? [] : (patternsRaw.decoys || []);
  const guidelines = readText('guidelines.md');

  const tagIndex = {};
  for (const c of taxonomy.categories || []) {
    for (const t of c.issue_tags || []) tagIndex[t.tag] = { ...t, category: c.code };
  }
  const unitIndex = Object.fromEntries(units.map((u) => [String(u.unit), u]));
  const techIndex = Object.fromEntries(technicians.map((t) => [t.id, t]));
  const priorityIndex = Object.fromEntries((taxonomy.priorities || []).map((p) => [p.code, p]));

  cache = {
    taxonomy, units, technicians, history, complaints, answerKey, patterns, decoys, guidelines,
    tagIndex, unitIndex, techIndex, priorityIndex,
  };
  return cache;
}

export function unitInfo(unit) {
  if (typeof unit !== 'string' && typeof unit !== 'number') return null;
  const u = String(unit || '').trim();
  const d = loadData();
  const rec = Object.hasOwn(d.unitIndex, u) ? d.unitIndex[u] : null;
  const m = /^([1-6])(\d{2})$/.exec(u);
  if (!m) return rec || null;
  const stackNum = Number(m[2]);
  if (stackNum < 1 || stackNum > 25) return rec || null;
  return {
    unit: u,
    floor: Number(m[1]),
    stack: m[2],
    wing: stackNum <= 12 ? 'west' : 'east',
    ...(rec || {}),
  };
}

export function unitHistory(unit, limit = 10) {
  const d = loadData();
  return d.history
    .filter((h) => String(h.unit) === String(unit))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, limit);
}

// ---- time helpers (the sim week is in December, so New York is UTC-5 throughout) ----
const OFFSET_MS = 5 * 3600 * 1000;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function localParts(iso) {
  const t = new Date(Date.parse(iso) - OFFSET_MS);
  return {
    day: DAYS[t.getUTCDay()],
    dayIndex: t.getUTCDay(),
    minutes: t.getUTCHours() * 60 + t.getUTCMinutes(),
    date: t.toISOString().slice(0, 10),
  };
}

export function toLocalIso(ms) {
  const t = new Date(ms - OFFSET_MS);
  return t.toISOString().slice(0, 19) + SIM.offset;
}

export function addHours(iso, h) {
  return toLocalIso(Date.parse(iso) + h * 3600 * 1000);
}

export function nowIso() {
  return SIM.now;
}

export { DAYS };
