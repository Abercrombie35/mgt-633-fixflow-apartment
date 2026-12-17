// Vercel serverless function: live tickets for the online site (https://mgt-633-fixflow-apartment.vercel.app).
// All the logic is in fixflow/src/live.js; see the README section "Live tickets" for the settings it needs.
import { handleTickets } from '../fixflow/src/live.js';

async function readJson(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? safeParse(req.body) : req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 100_000) break; chunks.push(c); }
  return safeParse(Buffer.concat(chunks).toString('utf8'));
}
function safeParse(s) { try { return s ? JSON.parse(s) : {}; } catch { return {}; } }

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const query = req.query || Object.fromEntries(url.searchParams);
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || String(req.headers['x-real-ip'] || '') || req.socket?.remoteAddress || '';
  let out;
  try {
    const body = req.method === 'POST' ? await readJson(req) : {};
    out = await handleTickets({ method: req.method, query, body, headers: req.headers, ip });
  } catch (e) {
    console.error('tickets function failed:', e);
    out = { status: 500, body: { error: 'Something went wrong with live tickets. Please try again.' } };
  }
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(out.body));
}
