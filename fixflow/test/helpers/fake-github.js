// An in-memory stand-in for the GitHub issues API, for tests of live tickets (src/tickets.js, src/live.js,
// scripts/triage-issue.mjs). Use `fake.fetch` as fetchImpl. `fake.events` records label additions, which
// is what starts the Claude triage Action on real GitHub.
// `start` sets the time of the first issue; pass the test's simulated time so "created in the last hour"
// means the same thing to the fake and to the code under test (issue #25).
export function fakeGitHub({ repo = 'owner/repo', start = '2026-12-16T15:00:00Z' } = {}) {
  const issues = new Map();
  const comments = [];
  const events = [];
  let next = 1;
  let clock = Date.parse(start);
  const stamp = () => new Date((clock += 1000)).toISOString();
  const json = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const view = (i) => ({ ...i, labels: i.labels.map((name) => ({ name })) });
  const setLabels = (i, names, by) => {
    for (const n of names) if (!i.labels.includes(n)) events.push({ type: 'labeled', issue: i.number, label: n, by });
    i.labels = [...new Set(names)];
  };

  async function fetchImpl(url, init = {}) {
    const u = new URL(url);
    const prefix = `/repos/${repo}`;
    if (!u.pathname.startsWith(prefix)) return json(404, { message: 'Not Found' });
    if (!String(init.headers?.Authorization || '').startsWith('Bearer ')) return json(401, { message: 'Bad credentials' });
    const path = u.pathname.slice(prefix.length);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : {};
    let m;
    if (method === 'GET' && path === '/issues') {
      const label = u.searchParams.get('labels');
      const state = u.searchParams.get('state') || 'open';
      const since = u.searchParams.get('since');
      const page = Number(u.searchParams.get('page') || 1);
      const per = Number(u.searchParams.get('per_page') || 30);
      const all = [...issues.values()]
        .filter((i) => (!label || i.labels.includes(label)) && (state === 'all' || i.state === state) && (!since || i.updated_at >= since))
        .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
      return json(200, all.slice((page - 1) * per, page * per).map(view));
    }
    if (method === 'POST' && path === '/issues') {
      const n = next++;
      const t = stamp();
      const i = { number: n, title: body.title, body: body.body || '', state: 'open', state_reason: null, labels: [], created_at: t, updated_at: t, closed_at: null };
      issues.set(n, i);
      setLabels(i, body.labels || [], 'create');
      return json(201, view(i));
    }
    if ((m = /^\/issues\/(\d+)$/.exec(path))) {
      const i = issues.get(Number(m[1]));
      if (!i) return json(404, { message: 'Not Found' });
      if (method === 'GET') return json(200, view(i));
      if (method === 'PATCH') {
        for (const k of ['title', 'body']) if (body[k] !== undefined) i[k] = body[k];
        if (body.labels) setLabels(i, body.labels, 'patch');
        if (body.state && body.state !== i.state) { i.state = body.state; i.closed_at = body.state === 'closed' ? stamp() : null; }
        if (body.state_reason !== undefined) i.state_reason = body.state_reason;
        if (i.body.length > 65536) return json(422, { message: 'body is too long (maximum is 65536 characters)' });
        i.updated_at = stamp();
        return json(200, view(i));
      }
    }
    if (method === 'POST' && (m = /^\/issues\/(\d+)\/labels$/.exec(path))) {
      const i = issues.get(Number(m[1]));
      if (!i) return json(404, { message: 'Not Found' });
      setLabels(i, [...i.labels, ...(body.labels || [])], 'add');
      i.updated_at = stamp();
      return json(200, view(i).labels);
    }
    if (method === 'POST' && (m = /^\/issues\/(\d+)\/comments$/.exec(path))) {
      comments.push({ issue: Number(m[1]), body: body.body });
      return json(201, { id: comments.length });
    }
    return json(404, { message: `No fake for ${method} ${path}` });
  }
  return { fetch: fetchImpl, issues, comments, events, repo };
}
