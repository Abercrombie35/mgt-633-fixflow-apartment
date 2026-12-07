"""Labeler agreement, the way the professor asked for it.

1. Each teammate labels the cases blind with labeling/label-cases.html (or labeling/labeling-sheet.csv)
   and saves the CSV in labeling/labels/<name>.csv.
2. Run:  python3 eval/agreement.py [--run results/runs/<run>.json]
3. It reports, BEFORE anyone reconciles:
   - how often each pair of humans matched on follow-up, category, priority and escalation (+ Cohen's kappa).
     The human-vs-human priority agreement is the benchmark for the AI.
   - how often the AI (a test-bench run) matched each human, on the same fields.
   - every case where humans disagreed: candidates for "needs the manager's judgment", and for
     acceptable_priorities in the answer key.
Writes docs/LABEL_AGREEMENT.md and labeling/disagreements.csv.
The AI second labeler (data/labels_labeler_b.json) is reported separately: it is not a human benchmark."""
import json, csv, collections, pathlib, sys, itertools, glob

root = pathlib.Path(__file__).resolve().parent.parent
FIELDS = ['needs_followup', 'category', 'issue_tag', 'priority', 'safety_escalation']
NAMES = {'needs_followup': 'Follow-up first', 'category': 'Category', 'issue_tag': 'Issue tag', 'priority': 'Priority', 'safety_escalation': 'Escalate'}
yn = lambda v: {'y': True, 'yes': True, 'true': True, '1': True, 'n': False, 'no': False, 'false': False, '0': False}.get(str(v).strip().lower())

def load_csv(p, key, tags, categories):
    out, name = {}, pathlib.Path(p).stem.replace('labels-', '')
    names, seen = set(), set()
    with open(p, encoding='utf-8-sig') as f:
        for line, r in enumerate(csv.DictReader(f), start=2):
            g = lambda *ks: next((r[k] for k in r if k and any(k.lower().startswith(x) for x in ks) and r[k] not in (None, '')), '')
            cid = g('id').strip()
            if not cid: continue
            if cid not in key or cid in seen:
                raise ValueError(f'{p}:{line}: unknown or duplicate case ID {cid}')
            seen.add(cid)
            if g('labeler').strip(): names.add(g('labeler').strip())
            followup, escalation = g('needs_followup').strip(), g('escalate', 'safety_escalation').strip()
            category, tag, priority = g('category').strip(), g('issue_tag').strip(), g('priority').strip().upper()
            if (followup and yn(followup) is None) or (escalation and yn(escalation) is None):
                raise ValueError(f'{p}:{line}: follow-up and escalation must be Y or N')
            if (category and category not in categories) or (tag and (tag not in tags or (category and tags[tag] != category))):
                raise ValueError(f'{p}:{line}: category and issue tag must match the taxonomy')
            if priority and priority not in {'P1', 'P2', 'P3', 'P4'}:
                raise ValueError(f'{p}:{line}: priority must be P1 through P4')
            rec = {'needs_followup': yn(followup), 'category': category or None, 'issue_tag': tag or None,
                   'priority': priority or None, 'safety_escalation': yn(escalation), 'notes': g('notes')}
            if any(rec[f] is not None for f in FIELDS): out[cid] = rec
    if len(names) > 1: raise ValueError(f'{p}: one labeler per file is required')
    if names: name = names.pop()
    return name, out

def kappa(pairs):
    pairs = [(str(a), str(b)) for a, b in pairs]
    if not pairs: return None, None
    po = sum(a == b for a, b in pairs) / len(pairs)
    ca, cb = collections.Counter(a for a, _ in pairs), collections.Counter(b for _, b in pairs)
    pe = sum(ca[k] * cb[k] for k in set(ca) | set(cb)) / len(pairs) ** 2
    return po, ((po - pe) / (1 - pe) if pe < 1 else None)

def compare(A, B):
    ids = sorted(set(A) & set(B))
    res = {}
    for f in FIELDS:
        pairs = [(A[i][f], B[i][f]) for i in ids if A[i].get(f) is not None and B[i].get(f) is not None]
        res[f] = (*kappa(pairs), len(pairs))
    return res

key = {x['id']: x for x in json.loads((root / 'data/answer_key.json').read_text(encoding='utf-8'))}
taxonomy = json.loads((root / 'data/taxonomy.json').read_text(encoding='utf-8'))
categories = {c['code'] for c in taxonomy['categories']}
tags = {t['tag']: c['code'] for c in taxonomy['categories'] for t in c['issue_tags']}
humans = {}
for p in sorted(glob.glob(str(root / 'labeling/labels/*.csv'))):
    name, votes = load_csv(p, key, tags, categories)
    if not votes: continue
    if name in humans: raise SystemExit(f'Duplicate labeler {name}. Keep one CSV per person.')
    humans[name] = votes
run_path = sys.argv[sys.argv.index('--run') + 1] if '--run' in sys.argv else None
ai = {}
if run_path:
    run = json.loads(pathlib.Path(run_path).read_text(encoding='utf-8'))
    for r in run['results']:
        if r and not r.get('error') and r.get('fields'):
            ai[r['id']] = {'needs_followup': r['fields']['followup']['got'], 'category': r['fields']['category']['got'],
                           'issue_tag': r.get('issue_tag', {}).get('got'), 'priority': r['fields']['priority']['got'], 'safety_escalation': r['fields']['escalation']['got']}
pct = lambda x: '—' if x is None else f'{x:.0%}'
kp = lambda x: '—' if x is None else f'{x:.2f}'
out = ['# Labeler agreement', '',
       'Measured **before** any disagreement is resolved. Agreement = share of cases where two labelers gave the same answer; kappa corrects for agreement by chance (0 = chance, 1 = perfect).', '']

if len(humans) >= 2:
    out += [f'## Human vs human ({len(humans)} labelers: {", ".join(humans)})', '',
            '| Pair | ' + ' | '.join(NAMES[f] for f in FIELDS) + ' | Cases |', '|---|' + '---|' * (len(FIELDS) + 1)]
    pr_agree = []
    for a, b in itertools.combinations(humans, 2):
        c = compare(humans[a], humans[b]); pr_agree.append(c['priority'][0])
        out.append(f'| {a} vs {b} | ' + ' | '.join(f'{pct(c[f][0])} (κ {kp(c[f][1])})' for f in FIELDS) + f' | {c["priority"][2]} |')
    available = [x for x in pr_agree if x is not None]
    out += ['', f'Mean pairwise human priority agreement is {pct(sum(available) / len(available))}.' if available else 'No overlapping human priority labels are available.', '']
elif humans:
    out += ['## Human labels', '', f'Only one human labeler so far ({", ".join(humans)}). Add a second CSV to `labeling/labels/` to get the human benchmark.', '']
else:
    out += ['## Human labels', '', '**Not collected yet.** Each teammate labels the cases blind with `labeling/label-cases.html` and saves the CSV to `labeling/labels/`. Then re-run this script.', '']

if humans:
    out += ['## Each human vs the answer key' + (' and vs the AI' if ai else ''), '', '| Labeler | Priority vs key | Escalate vs key' + (' | Priority vs AI | Escalate vs AI' if ai else '') + ' |', '|---|---|---|' + ('---|---|' if ai else '')]
    for n, H in humans.items():
        ck = compare(H, key); row = f'| {n} | {pct(ck["priority"][0])} | {pct(ck["safety_escalation"][0])}'
        if ai: ca = compare(H, ai); row += f' | {pct(ca["priority"][0])} | {pct(ca["safety_escalation"][0])}'
        out.append(row + ' |')
    out.append('')
    # disagreements among humans (or human vs key when only one human)
    rows = []
    for cid in sorted(key):
        votes = {n: H[cid] for n, H in humans.items() if cid in H}
        if not votes: continue
        pri = {n: v['priority'] for n, v in votes.items() if v.get('priority')}
        esc = {n: v['safety_escalation'] for n, v in votes.items() if v.get('safety_escalation') is not None}
        cmp_pri = set(pri.values()) | ({key[cid]['priority']} if len(humans) == 1 else set())
        cmp_esc = set(esc.values()) | ({key[cid]['safety_escalation']} if len(humans) == 1 else set())
        if len(cmp_pri) > 1 or len(cmp_esc) > 1:
            rows.append([cid, key[cid]['priority'], '; '.join(f'{n}: {p}' for n, p in pri.items()), '; '.join(f'{n}: {"Y" if e else "N"}' for n, e in esc.items()), ai.get(cid, {}).get('priority', ''), ' | '.join(f'{n}: {v.get("notes","")}' for n, v in votes.items() if v.get('notes'))])
    with open(root / 'labeling/disagreements.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f); w.writerow(['case', 'answer_key_priority', 'human_priorities', 'human_escalate', 'ai_priority', 'notes']); w.writerows(rows)
    out += [f'## Cases where labelers disagreed ({len(rows)})', '',
            'These are the natural "needs her judgment" cases. Where more than one answer is reasonable, add it to `acceptable_priorities` in the answer key (in `data/build_data.py`) instead of forcing one answer. Full list: `labeling/disagreements.csv`.', '',
            '| Case | Key | Humans (priority) | Humans (escalate) | AI |', '|---|---|---|---|---|']
    out += [f'| {r[0]} | {r[1]} | {r[2]} | {r[3]} | {r[4]} |' for r in rows[:40]]
    out.append('')

# AI second labeler, kept for the record
bfile = root / 'data/labels_labeler_b.json'
if bfile.exists():
    B = {x['id']: x for x in json.loads(bfile.read_text(encoding='utf-8'))}
    c = compare(key, B)
    out += ['## For the record: AI vs AI (not a human benchmark)', '',
            f'A second AI labeled the first {c["priority"][2]} cases blind. Agreement with the AI-written key is ' + ', '.join(f'{NAMES[f]} {pct(c[f][0])}' for f in FIELDS) + '.', '']
    dis = [i for i in sorted(set(key) & set(B)) if any(key[i].get(f) != B[i].get(f) for f in FIELDS)]
    if dis: out.append('AI-vs-AI disagreements: ' + ', '.join(dis) + '.')
# key corrections made after a run
corr = [k for k in key.values() if k.get('key_corrected')]
if corr:
    out += ['', '## Answer-key corrections made after seeing a run', '']
    out += [f'- {k["id"]}: {k["key_corrected"]}' for k in corr]
(root / 'docs/LABEL_AGREEMENT.md').write_text('\n'.join(out) + '\n', encoding='utf-8')
print('\n'.join(out[:30]))
