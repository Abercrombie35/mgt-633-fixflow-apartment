// Model providers. Every call returns { output, usage, cost_usd, latency_ms, raw }.
//  - anthropic : Anthropic API via the official SDK (needs ANTHROPIC_API_KEY or `ant auth login`, kept server-side)
//  - claude-cli: Claude Code on your own login (`claude -p`), for demos on your own laptop
//  - rules     : no AI at all; keyword baseline used for comparison and offline demos
import { spawn } from 'node:child_process';
import { rulesTriage } from './baseline.js';

// $ per million tokens (Anthropic list prices; cache write = 1.25x input for 5-minute cache)
export const PRICING = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01 },
  'claude-fable-5-2': { in: 8, out: 40, cacheRead: 0.2 },
};

export function priceFor(model, u) {
  const p = PRICING[model];
  if (!p) return null;
  return ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out
    + (u.cache_write_tokens || 0) * p.in * 1.25 + (u.cache_read_tokens || 0) * p.cacheRead) / 1e6;
}

const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

let anthropicClient = null;
async function client() {
  if (!anthropicClient) {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    anthropicClient = new Anthropic();
  }
  return anthropicClient;
}

export function apiKeyPresent() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

async function callAnthropic({ system, user, images = [], schema, model, effort }) {
  const c = await client();
  const content = [
    ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } })),
    { type: 'text', text: user },
  ];
  const params = {
    model,
    max_tokens: 4000,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
    output_config: { effort, format: { type: 'json_schema', schema } },
  };
  const t0 = Date.now();
  let res;
  if (FALLBACK_MODELS.has(model)) {
    // Server-side refusal fallback (beta): if a safety classifier declines, the API retries on a fallback model.
    try {
      res = await c.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' });
    } catch (e) {
      if (e?.status === 400 && /fallback/i.test(String(e.message))) res = await c.messages.create(params);
      else throw e;
    }
  } else {
    res = await c.messages.create(params);
  }
  const latency_ms = Date.now() - t0;
  if (res.stop_reason === 'refusal') throw new Error('Model declined the request (refusal)');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const usage = {
    input_tokens: res.usage.input_tokens || 0,
    output_tokens: res.usage.output_tokens || 0,
    cache_read_tokens: res.usage.cache_read_input_tokens || 0,
    cache_write_tokens: res.usage.cache_creation_input_tokens || 0,
  };
  return { output: JSON.parse(text), usage, cost_usd: priceFor(model, usage), latency_ms, raw: text, model: res.model };
}

function callClaudeCli({ system, user, schema, model, effort, images = [] }) {
  return new Promise((resolve, reject) => {
    // Photos need the stream-json input format (one user message with image blocks); text-only stays on plain JSON.
    const stream = images.length > 0;
    const args = ['-p', '--system-prompt', system, '--tools', '', '--strict-mcp-config', '--setting-sources', '',
      '--no-session-persistence', '--output-format', stream ? 'stream-json' : 'json', '--model', model, '--json-schema', JSON.stringify(schema)];
    if (stream) args.push('--input-format', 'stream-json', '--verbose');
    if (effort) args.push('--effort', effort);
    const t0 = Date.now();
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { stdio: ['pipe', 'pipe', 'pipe'], cwd: process.env.TMPDIR || '/tmp' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('claude CLI timed out after 180s')); }, 180000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const j = stream
          ? JSON.parse(out.trim().split('\n').reverse().find((l) => l.includes('"type":"result"')) || '{}')
          : JSON.parse(out);
        if (j.is_error) return reject(new Error(`claude CLI error: ${j.result || j.subtype}`));
        const output = j.structured_output || JSON.parse(j.result);
        const u = j.usage || {};
        const usage = {
          input_tokens: u.input_tokens || 0,
          output_tokens: u.output_tokens || 0,
          cache_read_tokens: u.cache_read_input_tokens || 0,
          cache_write_tokens: u.cache_creation_input_tokens || 0,
          thinking_tokens: u.output_tokens_details?.thinking_tokens || 0,
        };
        // modelUsage lists every model the CLI actually called, so callers can check it against the one they asked for.
        const models_used = Object.keys(j.modelUsage || {});
        resolve({ output, usage, cost_usd: j.total_cost_usd ?? priceFor(model, usage), latency_ms: Date.now() - t0, raw: j.result || JSON.stringify(output), model, models_used });
      } catch (e) {
        reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    if (stream) {
      const content = [
        ...images.map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } })),
        { type: 'text', text: user },
      ];
      child.stdin.end(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    } else child.stdin.end(user);
  });
}

export async function callModel(opts) {
  const { provider } = opts;
  if (provider === 'rules') {
    const t0 = Date.now();
    const output = rulesTriage(opts.request);
    return { output, usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 }, cost_usd: 0, latency_ms: Date.now() - t0, raw: JSON.stringify(output), model: 'keyword-rules' };
  }
  if (provider === 'claude-cli') return callClaudeCli(opts);
  return callAnthropic(opts);
}

export async function cliAvailable() {
  return new Promise((resolve) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', ['--version'], { stdio: 'ignore' });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}
