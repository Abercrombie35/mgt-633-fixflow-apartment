// Browser build of src/llm.js: the model call goes through the Claude artifact runtime
// ("sample" capability), on the viewer's own Claude account. No API key anywhere.
import { rulesTriage } from '../src/baseline.js';

export const PRICING = {};
export function priceFor() { return null; }
export function apiKeyPresent() { return false; }
export async function cliAvailable() { return false; }

let samplePromise = null;
export function getSample() {
  if (!samplePromise) {
    samplePromise = (async () => {
      try { return (await globalThis.claude?.use?.('sample')) || null; } catch { return null; }
    })();
  }
  return samplePromise;
}

function dataUrlToBlob(u) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(u || '');
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}

export async function callModel(opts) {
  const { provider, system, user, schema, images = [], effort } = opts;
  const t0 = Date.now();
  if (provider === 'rules') {
    const output = rulesTriage(opts.request);
    return { output, usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 }, cost_usd: 0, latency_ms: Date.now() - t0, raw: JSON.stringify(output), model: 'keyword-rules' };
  }
  const sample = await getSample();
  if (!sample) throw new Error('Claude is not available in this view (open the page inside Claude, or switch Settings to "Rules only").');
  // The runtime has no system role: instructions, data and the output format go in one user turn.
  const prompt = `${system}\n\n## Output format\nReply with ONLY one JSON object matching this JSON Schema (no prose, no code fence):\n${JSON.stringify(schema)}\n\n## The request\n${user}`;
  const blobs = images.map((i) => dataUrlToBlob(`data:${i.media_type};base64,${i.data}`)).filter(Boolean);
  const callOpts = { modelTier: 'default', effort: effort === 'medium' || effort === 'high' ? effort : 'low', cache: false };
  if (blobs.length) callOpts.images = blobs;
  let output;
  try {
    output = await sample.json(prompt, callOpts);
  } catch (e) {
    if (e && e.code === 'images_unavailable' && blobs.length) {
      delete callOpts.images;
      output = await sample.json(prompt, callOpts);
    } else {
      throw new Error(e?.code === 'not_granted' ? 'You declined to let this page use Claude. Switch Settings to "Rules only" to keep trying it without AI.' : `Claude call failed (${e?.code || 'error'})`);
    }
  }
  // The runtime does not report token usage; estimate it (about 4 characters per token) and say so.
  const estIn = Math.round(prompt.length / 4);
  const estOut = Math.round(JSON.stringify(output).length / 4);
  return {
    output,
    usage: { input_tokens: estIn, output_tokens: estOut, cache_read_tokens: 0, cache_write_tokens: 0, estimated: true },
    cost_usd: null,
    latency_ms: Date.now() - t0,
    raw: JSON.stringify(output),
    model: 'Claude (your account)',
    images_sent: callOpts.images?.length || 0,
  };
}
