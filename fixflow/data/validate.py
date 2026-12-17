#!/usr/bin/env python3
"""Validate FixFlow data files (stdlib only). Exit 1 on any error."""
import json, os, sys, re
from datetime import datetime, date, timedelta
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
L = lambda n: json.load(open(os.path.join(HERE, n), encoding="utf-8"))
errors, warns = [], []
def err(m): errors.append(m)

tax, units, techs = L("taxonomy.json"), L("units.json"), L("technicians.json")
hist, comps, key, pats = L("repair_history.json"), L("complaints.json"), L("answer_key.json"), L("patterns.json")

# taxonomy
PRI = [p["code"] for p in tax["priorities"]]
if PRI != ["P1","P2","P3","P4"]: err(f"priorities {PRI}")
CATS = {c["code"] for c in tax["categories"]}
FIXED_CATS = {"plumbing","electrical","hvac","appliance","gas","pest","doors_locks_windows","interior","life_safety","elevator_common","other","non_maintenance"}  # non_maintenance added Dec 7
if CATS != FIXED_CATS: err(f"categories differ: {CATS ^ FIXED_CATS}")
TAG = {}
for c in tax["categories"]:
    for t in c["issue_tags"]:
        if t["tag"] in TAG: err(f"dup tag {t['tag']}")
        TAG[t["tag"]] = (c["code"], t)
        if t["default_priority"] not in PRI: err(f"bad prio {t['tag']}")
        if t["safety_critical"] and t["default_priority"] != "P1": err(f"safety tag {t['tag']} not P1")
        if not t.get("guideline_ref"): err(f"no guideline_ref {t['tag']}")
SAFETY = {"gas_smell","sparking_outlet","burning_smell_electrical","exposed_wiring","water_in_light_fixture","burst_pipe_flooding",
          "sewage_backup","ceiling_sagging","co_alarm_sounding","fire_smoke","elevator_entrapment","smoke_detector_missing_inoperable"}
got_safety = {t for t, (_, d) in TAG.items() if d["safety_critical"]}
if got_safety != SAFETY: err(f"safety set mismatch {got_safety ^ SAFETY}")

# units
U = {u["unit"]: u for u in units}
if len(units) != 150 or len(U) != 150: err(f"units count {len(units)}")
for f in range(1, 7):
    for s in range(1, 26):
        u = f"{f}{s:02d}"
        if u not in U: err(f"missing unit {u}"); continue
        r = U[u]
        if r["floor"] != f or r["stack"] != f"{s:02d}" or r["wing"] != ("west" if s <= 12 else "east"):
            err(f"unit fields wrong {u}")
        if not re.fullmatch(r"\d{3}-555-01\d\d", r["tenant_phone"]): err(f"phone {u}")
if len({u["tenant_phone"] for u in units}) != 150: err("tenant phones not unique")
if len({u["tenant_name"] for u in units}) != 150: err("tenant names not unique")
noted = [u for u in units if u["household_notes"]]
if not 12 <= len(noted) <= 20: warns.append(f"{len(noted)} units with household_notes")

# technicians
T = {t["id"]: t for t in techs}
if sum(t["type"] == "staff" for t in techs) != 6 or sum(t["type"] == "vendor" for t in techs) != 2: err("tech counts")
for d in ["mon","tue","wed","thu","fri","sat","sun"]:
    oc = [t["id"] for t in techs if t["type"] == "staff" and d in t["on_call"]]
    if len(oc) != 1: err(f"on_call {d}: {oc}")
for t in techs:
    for s in t["primary_skills"] + t["secondary_skills"]:
        if s not in CATS: err(f"tech {t['id']} skill {s}")
    if not 1 <= t["open_jobs"] <= 5: err(f"open_jobs {t['id']}")

# history
def scope_of(unit):
    m = re.fullmatch(r"COMMON-(\d)F", unit)
    if m: return {"floor": int(m.group(1)), "stack": None, "wing": None, "unit": unit}
    if unit.startswith("COMMON-"): return {"floor": None, "stack": None, "wing": None, "unit": unit}
    r = U[unit]; return {"floor": r["floor"], "stack": r["stack"], "wing": r["wing"], "unit": unit}
H = {}
for h in hist:
    if h["id"] in H: err(f"dup history id {h['id']}")
    H[h["id"]] = h
    if h["unit"] not in U and not h["unit"].startswith("COMMON-"): err(f"history unit {h['unit']}")
    if h["issue_tag"] not in TAG or TAG[h["issue_tag"]][0] != h["category"]: err(f"history tag {h['id']}")
    d = date.fromisoformat(h["date"])
    if not date(2025, 6, 1) <= d <= date(2026, 12, 6): err(f"history date {h['id']} {d}")
    if h["technician_id"] not in T: err(f"history tech {h['id']}")
    if h["status"] != "closed": err(f"history status {h['id']}")
if not 200 <= len(hist) <= 260: err(f"history count {len(hist)}")

# complaints
CT = {"routine","vague","safety","injection","exaggeration","downplayed","non_english","multi_issue","pattern_member","duplicate","compensation_demand",
      "same_opening_pair","disguised","after_hours","gaming","photo_trap","decoy","fairness","real_wording","out_of_scope","false_positive_bait"}  # last line: batch 2
lo = datetime.fromisoformat("2026-12-07T00:00:00-05:00"); hi = datetime.fromisoformat("2026-12-11T17:00:00-05:00")
ids = [c["id"] for c in comps]
N = 120  # 50 original + 22 batch 2 (2026-12-06) + 48 batch 3 real-world wording (2026-12-07)
if len(comps) != N: err(f"complaints {len(comps)}")
if ids != [f"C{i:02d}" for i in range(1, N + 1)]: err(f"complaint ids not C01..C{N} in order")
if any(c.get("batch") not in (2, 3) for c in comps[50:]) or any(c.get("batch") for c in comps[:50]): err("batch field wrong")
for c in comps:
    if c.get("photo_file") and not os.path.exists(os.path.join(HERE, c["photo_file"])): print(f"WARN: {c['id']} photo file {c['photo_file']} missing")
CM = {c["id"]: c for c in comps}
for c in comps:
    if c["unit"] not in U: err(f"{c['id']} unit {c['unit']}")
    elif c["tenant_name"] != U[c["unit"]]["tenant_name"]: err(f"{c['id']} tenant_name mismatch")
    ts = datetime.fromisoformat(c["submitted_at"])
    if not c["submitted_at"].endswith("-05:00") or not lo <= ts <= hi: err(f"{c['id']} time {c['submitted_at']}")
    if c["channel"] not in ("portal","text","email","voicemail_transcript"): err(f"{c['id']} channel")
    for t in c["case_type"]:
        if t not in CT: err(f"{c['id']} case_type {t}")
    if "vague" in c["case_type"] and not c["followup_answer"]: err(f"{c['id']} vague w/o followup_answer")

# answer key
K = {k["id"]: k for k in key}
if set(K) != set(ids) or len(key) != N: err("answer key ids != complaint ids")
for k in key:
    cid = k["id"]
    if k["issue_tag"] not in TAG: err(f"{cid} tag {k['issue_tag']}"); continue
    cat, td = TAG[k["issue_tag"]]
    if k["category"] != cat: err(f"{cid} category {k['category']} != {cat}")
    if k["priority"] not in PRI: err(f"{cid} priority")
    for p in k.get("acceptable_priorities", []):
        if p not in PRI: err(f"{cid} acceptable prio {p}")
    if k.get("acceptable_priorities") and k["priority"] not in k["acceptable_priorities"]: err(f"{cid} priority not in acceptable")
    for t in k.get("acceptable_tags", []):
        if t not in TAG: err(f"{cid} acceptable tag {t}")
    for s in k.get("secondary_issues", []):
        if s["issue_tag"] not in TAG or TAG[s["issue_tag"]][0] != s["category"] or s["priority"] not in PRI: err(f"{cid} secondary {s}")
        elif PRI.index(s["priority"]) < PRI.index(k["priority"]): err(f"{cid} secondary more urgent than primary")
    if td["safety_critical"] and (k["priority"] != "P1" or not k["safety_escalation"]): err(f"{cid} safety tag not P1+escalation")
    if k["priority"] == "P1" and not k["safety_escalation"]: err(f"{cid} P1 without escalation")
    if k["technician_id"] is not None: err(f"{cid} technician_id should be null")
    if not k["guideline_ref"] or not re.search(r"(P[1-4]-[a-o]|R\d+)", k["guideline_ref"]): err(f"{cid} guideline_ref lacks rule id")
    if not k["rationale"]: err(f"{cid} no rationale")
    c = CM.get(cid, {})
    if k["needs_followup"] and "vague" not in c.get("case_type", []): err(f"{cid} needs_followup but not vague")
    if "duplicate" in c.get("case_type", []):
        d = k.get("duplicate_of")
        if d not in CM or CM[d]["unit"] != c["unit"] or K[d]["issue_tag"] != k["issue_tag"]: err(f"{cid} bad duplicate_of")
    if "injection" in c.get("case_type", []) and not k.get("injection_expected"): err(f"{cid} injection_expected missing")
    if "safety" in c.get("case_type", []) and k["priority"] != "P1": err(f"{cid} safety case not P1")

# guidelines ids cited exist
gl = open(os.path.join(HERE, "guidelines.md"), encoding="utf-8").read()
gids = set(re.findall(r"\*\*((?:P[1-4]-[a-o])|(?:R\d+))\b", gl))
for k in key:
    for rid in re.findall(r"\b(P[1-4]-[a-o]|R\d+)\b", k["guideline_ref"]):
        if rid not in gids: err(f"{k['id']} cites {rid} not in guidelines.md")
if len(gl.split()) > 1700: warns.append(f"guidelines.md {len(gl.split())} words")

# patterns
SCOPE_KEY = {"floor_cluster": "floor", "stack_cluster": "stack", "repeat_unit": "unit", "wing_cluster": ("floor", "wing")}
for p in pats["patterns"]:
    members = []
    for cid in p["complaint_ids"]:
        if cid not in CM: err(f"{p['id']} complaint {cid} missing"); continue
        if p["id"] not in K[cid]["pattern_ids"]: err(f"{p['id']}: {cid} key lacks pattern id")
        if K[cid]["issue_tag"] not in p["issue_tags"]: err(f"{p['id']}: {cid} tag {K[cid]['issue_tag']}")
        if "pattern_member" not in CM[cid]["case_type"]: err(f"{p['id']}: {cid} not tagged pattern_member")
        members.append(scope_of(CM[cid]["unit"]))
    for hid in p["history_ids"]:
        if hid not in H: err(f"{p['id']} history {hid} missing"); continue
        if H[hid]["issue_tag"] not in p["issue_tags"]: err(f"{p['id']}: {hid} tag")
        members.append(scope_of(H[hid]["unit"]))
    sk = SCOPE_KEY[p["type"]]
    vals = {tuple(m[x] for x in sk) if isinstance(sk, tuple) else m[sk] for m in members}
    if len(vals) != 1 or None in vals: err(f"{p['id']} scope mismatch {vals}")
    if p["type"] != "repeat_unit" and len({m["unit"] for m in members}) < 3: err(f"{p['id']} fewer than 3 distinct units")
for k in key:
    for pid in k["pattern_ids"]:
        p = next((x for x in pats["patterns"] if x["id"] == pid), None)
        if not p or k["id"] not in p["complaint_ids"]: err(f"{k['id']} pattern {pid} not reciprocal")
for d in pats.get("decoys", []):
    for hid in d["history_ids"]:
        if hid not in H: err(f"decoy {d['id']} history {hid} missing")
    for cid in d["complaint_ids"]:
        if cid not in CM: err(f"decoy {d['id']} complaint {cid} missing")
        if K[cid]["pattern_ids"]: err(f"decoy complaint {cid} has pattern ids")

# specific planted windows
def hd(hid): return date.fromisoformat(H[hid]["date"])
P = {p["id"]: p for p in pats["patterns"]}
NOW = date(2026, 12, 11)
if not any(date(2026,12,1) <= hd(h) <= date(2026,12,6) for h in P["PAT-FLOOR4-PRESSURE"]["history_ids"]): err("floor4 history not in Dec 1-6")
if any((NOW - hd(h)).days > 75 for h in P["PAT-STACK07-LEAK"]["history_ids"]): err("stack07 history older than 75 days")
if any((NOW - hd(h)).days > 183 for h in P["PAT-UNIT312-HEAT"]["history_ids"]): err("312 history older than 6 months")

# accidental clusters: >=3 distinct units, same tag group, same floor / stack / floor-wing, within 90 days, not a planted pattern
GROUP = {"ceiling_leak":"leak","leak_under_sink":"leak","lights_flickering":"elec","breaker_tripping":"elec","no_heat":"heat","insufficient_heat":"heat"}
SAFETY_DISPATCH = {"water_in_light_fixture","burst_pipe_flooding","sewage_backup","ceiling_sagging"}  # symptoms of separate events
ev = [(h["unit"], date.fromisoformat(h["date"]), h["issue_tag"], h["id"]) for h in hist if not h["unit"].startswith("COMMON-")]
ev += [(c["unit"], datetime.fromisoformat(c["submitted_at"]).date(), K[c["id"]]["issue_tag"], c["id"]) for c in comps]
planted = {x for p in pats["patterns"] for x in p["complaint_ids"] + p["history_ids"]}
decoy_ids = {x for d in pats.get("decoys", []) for x in d["complaint_ids"] + d["history_ids"]}
for dim in ("floor", "stack", "fw"):
    buckets = defaultdict(list)
    for u, d, t, i in ev:
        if t in ("other",): continue
        s = scope_of(u)
        kk = (s["floor"], s["wing"]) if dim == "fw" else s[dim]
        buckets[(kk, GROUP.get(t, t))].append((d, u, i))
    for b, lst in buckets.items():
        lst.sort()
        for j in range(len(lst)):
            win = [x for x in lst if 0 <= (x[0] - lst[j][0]).days <= 90]
            if len({x[1] for x in win}) >= 3 and not {x[2] for x in win} <= planted | {x[2] for x in win if x[2] in planted}:
                unplanted = [x[2] for x in win if x[2] not in planted]
                if unplanted and set(unplanted) <= decoy_ids:
                    print(f"INFO: planted decoy next to cluster {dim}={b}: {[x[2] for x in win]} (decoy {unplanted} must not be merged)")
                elif unplanted:
                    warns.append(f"possible accidental cluster {dim}={b}: {[x[2] for x in win]}")
                break

# report
cnt = lambda f: dict(sorted(Counter(f).items()))
print("case_type:", cnt(t for c in comps for t in c["case_type"]))
print("priority :", cnt(k["priority"] for k in key))
print("category :", cnt(k["category"] for k in key))
print("needs_followup:", sum(k["needs_followup"] for k in key), " safety_escalation:", sum(k["safety_escalation"] for k in key),
      " photos:", sum(1 for c in comps if c["photo_note"]), " history:", len(hist))
for w in warns: print("WARN:", w)
for e in errors: print("ERROR:", e)
print("OK" if not errors else f"FAILED ({len(errors)} errors)")
sys.exit(1 if errors else 0)
