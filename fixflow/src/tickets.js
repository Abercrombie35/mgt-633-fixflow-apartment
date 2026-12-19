// Live tickets: each tenant request from the online site is a GitHub issue in this (private) repository.
// The issue body holds a readable summary plus the full request (base64 JSON in an HTML comment), and the
// labels mirror its state so the manager can also work straight from GitHub. Used by the Vercel function
// (api/tickets.js) and the GitHub Action that runs Claude triage (scripts/triage-issue.mjs).
import crypto from 'node:crypto';

export const LABELS = { ticket: 'fixflow-ticket', needsAi: 'needs-ai', aiFailed: 'ai-failed', aiBudget: 'ai-budget' };
const MARK = 'fixflow-request';
const BODY_LIMIT = 60000; // GitHub's limit is 65,536 characters

/** Small GitHub REST client. `baseUrl` and `fetchImpl` are swappable for tests. */
export function githubClient({ token, repo, baseUrl = 'https://api.github.com', fetchImpl = globalThis.fetch }) {
  if (!token || !repo) throw new Error('githubClient needs a token and a repo ("owner/name")');
  async function call(method, route, body) {
    const res = await fetchImpl(`${baseUrl}/repos/${repo}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'fixflow-tickets',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
    if (!res.ok) {
      const e = new Error(`GitHub ${method} ${route.split('?')[0]} failed: ${res.status} ${data?.message || ''}`.trim());
      e.status = res.status;
      throw e;
    }
    return data;
  }
  return {
    /** Ticket issues, newest activity first (pull requests excluded). */
    async listTickets({ state = 'all', since, max = 300 } = {}) {
      const out = [];
      for (let page = 1; out.length < max && page <= Math.ceil(max / 100); page++) {
        const q = new URLSearchParams({ labels: LABELS.ticket, state, sort: 'updated', direction: 'desc', per_page: '100', page: String(page) });
        if (since) q.set('since', since);
        const batch = await call('GET', `/issues?${q}`);
        out.push(...batch.filter((i) => !i.pull_request));
        if (batch.length < 100) break;
      }
      return out.slice(0, max);
    },
    getIssue: (n) => call('GET', `/issues/${Number(n)}`),
    createIssue: (b) => call('POST', '/issues', b),
    updateIssue: (n, b) => call('PATCH', `/issues/${Number(n)}`, b),
    comment: (n, body) => call('POST', `/issues/${Number(n)}/comments`, { body }),
    addLabels: (n, labels) => call('POST', `/issues/${Number(n)}/labels`, { labels }),
  };
}

// ---- request <-> issue ----

/** Ticket id shown in the app for issue #n, and back. */
export const ticketId = (n) => `GH-${Number(n)}`;
export function issueNumber(id) {
  const m = /^GH-(\d+)$/.exec(String(id || ''));
  return m ? Number(m[1]) : null;
}

/** The request as stored: without the full prompt text, which is long and rebuilt on every triage. */
export function storedRequest(r) {
  const { llm, ...rest } = r;
  const keep = { ...rest };
  delete keep.ai_pending;
  if (llm) {
    const { prompt_sent, raw_output, ...meta } = llm; // eslint-disable-line no-unused-vars
    keep.llm = meta;
  }
  return keep;
}

// Tenant and AI text only ever appears inside fenced blocks, so @mentions and #references in it
// never notify anyone or link anywhere on GitHub.
function fenced(text) {
  return `~~~text\n${String(text || '').replace(/~~~/g, '~ ~ ~').slice(0, 3000)}\n~~~`;
}

function summaryMarkdown(r) {
  const t = r.triage || {};
  const wo = r.work_order;
  const lines = [
    `**Unit ${r.unit}** · ${r.status || 'new'}${t.priority ? ` · ${t.priority}` : ''}${t.category ? ` · ${t.category}` : ''}${r.ai_pending ? ' · Claude triage pending' : ''}`,
    '',
    '**Tenant reported**',
    fenced(r.text),
  ];
  if (t.summary) lines.push('', `**Triage:** ${t.summary.replace(/[@#]/g, (c) => `${c}​`)}`);
  if (wo) lines.push('', `**Draft work order ${wo.number}** (${wo.status}): ${wo.title}${wo.technician_id ? ` · technician ${wo.technician_id}` : ''}`);
  const reply = [...(r.conversation || [])].reverse().find((m) => m.role === 'agent');
  if (reply) lines.push('', '**Latest reply to the tenant**', fenced(reply.text));
  lines.push('', '_Managed by FixFlow. Approve, reject or mark done on the website (manager passcode), or close this issue to mark the job done._');
  return lines.join('\n');
}

/** Issue title, body and labels for a request. */
export function issueFields(r, { needsAi = false, aiFailed = false, aiBudget = false, pending = needsAi } = {}) {
  const stored = storedRequest(r);
  let json = JSON.stringify(stored);
  // Keep inside GitHub's size limit: drop the oldest conversation turns (the latest are what matter).
  while (json.length * 1.37 > BODY_LIMIT - 4000 && stored.conversation?.length > 4) {
    stored.conversation = [stored.conversation[0], ...stored.conversation.slice(2)];
    json = JSON.stringify(stored);
  }
  const t = r.triage || {};
  const labels = [LABELS.ticket];
  if (needsAi) labels.push(LABELS.needsAi);
  if (aiFailed) labels.push(LABELS.aiFailed);
  if (aiBudget) labels.push(LABELS.aiBudget);
  if (t.priority) labels.push(`priority:${t.priority}`);
  if (t.category) labels.push(`category:${t.category}`);
  if (r.status) labels.push(`status:${r.status}`);
  const title = `${t.priority ? `[${t.priority}] ` : ''}${r.work_order?.title || `New request — Unit ${r.unit}`}`.slice(0, 200);
  const body = `${summaryMarkdown({ ...r, ai_pending: pending })}\n\n<!-- ${MARK}\n${Buffer.from(json, 'utf8').toString('base64')}\n-->`;
  const closed = ['completed', 'rejected'].includes(r.status);
  return { title, body, labels, state: closed ? 'closed' : 'open', state_reason: closed ? (r.status === 'completed' ? 'completed' : 'not_planned') : null };
}

/** The request stored in an issue, or null if the issue is not a FixFlow ticket. */
export function requestFromIssue(issue) {
  const m = new RegExp(`<!-- ${MARK}\\n([A-Za-z0-9+/=]+)\\n-->`).exec(issue?.body || '');
  if (!m) return null;
  let r;
  try { r = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')); } catch { return null; }
  const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
  // Closed on GitHub by the manager: done (or, closed as "not planned", rejected).
  if (issue.state === 'closed' && !['completed', 'rejected'].includes(r.status)) {
    const done = issue.state_reason !== 'not_planned';
    const at = issue.closed_at || issue.updated_at || null;
    r.status = done ? 'completed' : 'rejected';
    if (done) r.completed_at = at;
    if (r.work_order) r.work_order = { ...r.work_order, status: done ? 'completed' : 'rejected' };
    r.closed_on_github = true;
    r.decision = r.decision || { action: done ? 'approve' : 'reject', note: '', at, by: 'manager (closed on GitHub)' };
    r.conversation = [...(r.conversation || []), { role: 'manager', text: done ? 'Job done. Thanks for your patience. If anything is still wrong, reply here.' : 'The manager closed this request.', at }];
  }
  return {
    ...r,
    id: ticketId(issue.number),
    issue_number: issue.number,
    live: true,
    rev: r.rev || 0,
    ai_pending: labels.includes(LABELS.needsAi),
    ai_failed: labels.includes(LABELS.aiFailed),
    ai_budget: labels.includes(LABELS.aiBudget),
  };
}

// ---- Claude token budget for live tickets (enforced by scripts/triage-issue.mjs) ----

/** Calendar month (UTC) of a date, as 'YYYY-MM'. Claude usage is counted per month. */
export const monthOf = (d = new Date()) => new Date(d).toISOString().slice(0, 7);

/** Tokens a Claude run used, input (uncached, cache writes and cache reads) plus output, from a request's `llm`. */
export const runTokens = (llm) => ['input_tokens', 'cache_write_tokens', 'cache_read_tokens', 'output_tokens'].reduce((s, k) => s + (Number(llm?.[k]) || 0), 0);

/** Claude tokens used in a month, summed over tickets. Each ticket keeps its own `ai_usage: { 'YYYY-MM': tokens }`. */
export const tokensUsedInMonth = (requests, month) => requests.reduce((s, r) => s + (Number(r?.ai_usage?.[month]) || 0), 0);

// ---- abuse limits for the open tenant form ----

/** One-way, keyed hash of a visitor's address, so repeat submissions can be counted without storing it. */
export function visitorKey(ip, secret) {
  return crypto.createHmac('sha256', String(secret || 'fixflow')).update(String(ip || 'unknown')).digest('hex').slice(0, 16);
}

/** Whether a new ticket is allowed, given recent ticket issues. Returns null, or the reason it is not. */
export function rateLimitReason(recentIssues, { visitor, now = Date.now(), perHour = 30, perVisitorPerHour = 5 } = {}) {
  const hourAgo = now - 3600e3;
  const recent = recentIssues.filter((i) => Date.parse(i.created_at) >= hourAgo);
  if (recent.length >= perHour) return 'The site has had too many new requests in the last hour. Please try again later, or call the office.';
  const mine = recent.filter((i) => requestFromIssue(i)?.visitor === visitor).length;
  if (visitor && mine >= perVisitorPerHour) return 'You have sent several requests in the last hour. Please reply on an existing request, or call the office.';
  return null;
}

/** Constant-time passcode check. */
export function passcodeOk(given, expected) {
  if (!expected || typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}
