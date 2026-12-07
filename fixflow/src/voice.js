import { randomUUID } from 'node:crypto';
import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './data.js';
import { safetyInstructions, safetyScan } from './rules.js';
import { voiceSessionConfig } from './voice-config.js';

const sessions = new Map();
const OPENAI_LIVE_URL = 'https://api.openai.com/v1/live/sessions';
const OPENAI_SETUP_ERROR = 'Voice needs an OpenAI API key. Set OPENAI_API_KEY, then restart FixFlow.';
const LOG_FILE = path.join(ROOT, 'results', 'voice_failures.jsonl');
const MAX_TRANSCRIPT = 30_000;
const UNIT = /^\d{3}$/;
const TOOL_CALL_ID = /^[\w-]{1,128}$/;
const string = (value) => typeof value === 'string' ? value : '';

function failure(code, extra = {}) {
  return { error: code, ...extra };
}

function nameMatches(given, listed) {
  const words = (name) => string(name).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
  const actual = words(listed);
  const caller = words(given);
  return caller.includes(actual[0]) || caller.includes(actual.at(-1));
}

function resultForCaller(request, language) {
  const triage = request.triage || {};
  const latest = [...(request.conversation || [])].reverse().find((m) => m.role === 'agent');
  const reply = latest?.text || triage.tenant_reply || '';
  const fixed = triage.safety_critical ? safetyInstructions(triage.issue_tag, request.checks?.safety_rule_ids) : '';
  // Read the existing actionable safety wording exactly. The app announces the manager alert separately.
  const safetyText = fixed && reply.includes(fixed)
    ? fixed.replace(/; we will send[^.]*\./i, '.').split(/(?<=\.)\s+/).filter((sentence) => !/^Our manager\b/i.test(sentence)).join(' ')
    : '';
  return {
    unit: request.unit,
    request_id: request.id,
    status: request.status,
    safety_critical: Boolean(triage.safety_critical),
    say_to_tenant: reply,
    followup_questions: request.status === 'needs_info' ? triage.followup_questions || [] : [],
    safety_text: safetyText,
    language,
  };
}

async function recordFailure(call, transcript, reason, unit = null) {
  const caller = string(transcript?.caller).slice(0, MAX_TRANSCRIPT);
  if (!caller.trim()) return false;
  try {
    await mkdir(path.dirname(LOG_FILE), { recursive: true });
    await appendFile(LOG_FILE, JSON.stringify({
      at: new Date().toISOString(), session_id: call.id, request_id: call.result?.request_id || null,
      unit: unit || call.result?.unit || null, reason,
      transcript: { caller, assistant: string(transcript?.assistant).slice(0, MAX_TRANSCRIPT) },
    }) + '\n', { encoding: 'utf8', mode: 0o600 });
    return true;
  } catch (error) {
    console.error('Could not write the voice failure transcript', error.code || error.name);
    return false;
  }
}

async function startSession(req, res, readBody, send) {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return send(res, 503, { error: OPENAI_SETUP_ERROR });
  const { sdp } = await readBody(req, 128 * 1024) || {};
  if (typeof sdp !== 'string' || !sdp.startsWith('v=0') || sdp.length > 64_000) {
    return send(res, 400, { error: 'A valid WebRTC offer is required.' });
  }

  try {
    const response = await fetch(OPENAI_LIVE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session: voiceSessionConfig(), transport: { type: 'webrtc', sdp } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      console.error('GPT-Live session creation failed', response.status, response.headers.get('x-request-id') || '');
      return send(res, 502, { error: 'Could not start GPT-Live. Check OpenAI API access, billing and project limits.' });
    }
    const live = await response.json();
    if (typeof live?.session?.id !== 'string' || live.transport?.type !== 'webrtc' || typeof live.transport.sdp !== 'string') {
      return send(res, 502, { error: 'GPT-Live did not return a WebRTC answer.' });
    }
    const id = randomUUID();
    const expires = setTimeout(() => sessions.delete(id), 60 * 60 * 1000);
    expires.unref();
    sessions.set(id, { id, expires, tail: Promise.resolve(), tools: new Map() });
    return send(res, 201, { session_id: id, sdp: live.transport.sdp });
  } catch (error) {
    console.error('GPT-Live session connection failed', error.name);
    return send(res, 502, { error: 'Could not connect to GPT-Live. Check the network and try again.' });
  }
}

async function executeTool(call, body, loopback, findRequest) {
  const { name, arguments: args, transcript } = body;
  if (!args || typeof args !== 'object' || Array.isArray(args)) return failure('invalid_arguments');
  if (call.terminalError) return call.terminalError;
  const unit = string(args.unit).trim();
  const tenantName = string(args.tenant_name).trim().slice(0, 100);
  const language = args.language === 'es' ? 'es' : 'en';

  if (name === 'verify_unit') {
    if (!UNIT.test(unit)) return { unit_exists: false, name_matches: false };
    try {
      const response = await fetch(`${loopback}/api/units/${unit}`, { signal: AbortSignal.timeout(5_000) });
      if (response.status === 404) return { unit_exists: false, name_matches: false };
      if (!response.ok) throw new Error('unit_lookup_failed');
      const record = await response.json();
      return { unit_exists: true, name_matches: nameMatches(tenantName, record.tenant_name) };
    } catch {
      call.failureSaved = await recordFailure(call, transcript, 'unit_lookup_failed', unit);
      call.terminalError = failure('fixflow_unavailable', { terminal: true, transcript_saved: call.failureSaved });
      return call.terminalError;
    }
  }

  const submit = name === 'submit_complaint';
  if (!submit && name !== 'send_followup_answers') return failure('unsupported_tool');
  if (submit && call.result) return { ...call.result, already_saved: true };
  if (submit && !UNIT.test(unit)) return failure('unknown_unit');
  if (!submit && (!call.request || args.request_id !== call.result?.request_id || findRequest(args.request_id) !== call.request)) {
    return failure('request_not_in_call');
  }

  // The WebRTC captions are the source of the report. Model arguments can quote them but cannot rewrite them.
  const text = string(transcript?.unsubmitted).trim();
  if (!text) return failure('transcript_missing');
  if (text.length > 5000) {
    call.failureSaved = await recordFailure(call, transcript, 'report_too_long', unit);
    call.terminalError = failure('report_too_long', { terminal: true, transcript_saved: call.failureSaved });
    return call.terminalError;
  }
  const route = submit ? '/api/requests' : `/api/requests/${encodeURIComponent(call.result.request_id)}/reply`;
  const payload = submit ? { unit, tenant_name: tenantName, text, channel: 'phone' } : { text };

  try {
    const response = await fetch(`${loopback}${route}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(65_000),
    });
    if (submit && response.status === 400) return failure('unknown_unit');
    if (!response.ok) throw new Error(`fixflow_http_${response.status}`);
    const request = await response.json();
    call.request = findRequest(request.id);
    call.result = resultForCaller(request, language);
    return call.result;
  } catch (error) {
    const timedOut = error.name === 'TimeoutError';
    const reason = timedOut ? 'fixflow_timeout' : 'fixflow_request_failed';
    call.failureSaved = await recordFailure(call, transcript, reason, unit);
    // An in-flight HTTP write can finish after a timeout. Keep this call from retrying that write.
    call.terminalError = failure(reason, { terminal: true, transcript_saved: call.failureSaved });
    return call.terminalError;
  }
}

export async function voiceApi(req, res, url, { readBody, send, findRequest }) {
  const port = req.socket.localPort;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, ...(port === 80 ? ['localhost', '127.0.0.1'] : [])]);
  if (!hosts.has(req.headers.host) || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
    return send(res, 403, { error: 'Voice intake is available only from the local FixFlow page.' });
  }
  const route = url.pathname;
  if (req.method === 'GET' && route === '/api/voice/status') {
    const configured = Boolean(process.env.OPENAI_API_KEY?.trim());
    return send(res, 200, configured ? { configured } : { configured, error: OPENAI_SETUP_ERROR });
  }
  if (req.method !== 'POST' || !['/api/voice/session', '/api/voice/tool', '/api/voice/end'].includes(route)) {
    return send(res, 404, { error: 'Unknown voice route.' });
  }
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    return send(res, 415, { error: 'Expected a JSON request.' });
  }
  if (route === '/api/voice/session') return startSession(req, res, readBody, send);

  const body = await readBody(req, 256 * 1024) || {};
  const call = sessions.get(body.session_id);
  if (!call || call.ended) return send(res, 404, { error: 'Voice call has ended.' });

  if (route === '/api/voice/end') {
    call.ended = true;
    await call.tail;
    if (!call.failureSaved && (body.tool_connection_failed === true || safetyScan(string(body.transcript?.unsubmitted)).length)) {
      call.failureSaved = await recordFailure(call, body.transcript, 'voice_closed_with_unfiled_details');
    }
    clearTimeout(call.expires);
    sessions.delete(call.id);
    return send(res, 200, { request_id: call.result?.request_id || null, unit: call.result?.unit || null, transcript_saved: Boolean(call.failureSaved) });
  }

  if (typeof body.call_id !== 'string' || !TOOL_CALL_ID.test(body.call_id)) return send(res, 400, { error: 'Invalid voice tool call ID.' });
  if (!call.tools.has(body.call_id)) {
    const result = call.tail.then(() => executeTool(call, body, `http://127.0.0.1:${port}`, findRequest));
    call.tools.set(body.call_id, result);
    call.tail = result.catch(() => {});
  }
  return send(res, 200, await call.tools.get(body.call_id));
}
