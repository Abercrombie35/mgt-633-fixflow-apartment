# FixFlow — Build Spec (shared contract for all build roles)

FixFlow is an AI intake-and-triage assistant for the property manager of **Maple Court Apartments**, a fictional 150-unit building. This file is the single source of truth for data shapes and the HTTP API. If you change a shape, update this file.

## 1. Building and simulation clock

- 6 floors x 25 units = 150 units. Unit ids are strings `"101"`–`"125"`, `"201"`–`"225"`, … `"601"`–`"625"`.
- `floor` = first digit. `stack` = last two digits (`"07"`). Units in the same stack sit directly above each other and share vertical water/drain lines.
- Units `X01`–`X12` are the **west wing**, `X13`–`X25` the **east wing**. Each wing of each floor has its own electrical sub-panel.
- Time zone: America/New_York, ISO strings with `-05:00`.
- **Simulation week:** Monday 2026-12-07 to Friday 2026-12-11. "Now" for the app = `2026-12-11T17:00:00-05:00`. It is winter (heating season).

## 2. Taxonomy (`data/taxonomy.json`)

```json
{
  "priorities": [
    {"code": "P1", "label": "Emergency", "nspire_severity": "Life-Threatening", "respond_within_hours": 2, "correct_within_hours": 24, "escalate_to_manager": true},
    {"code": "P2", "label": "Urgent",    "nspire_severity": "Severe",           "respond_within_hours": 24, "correct_within_hours": 24},
    {"code": "P3", "label": "Routine",   "nspire_severity": "Moderate",         "correct_within_hours": 720},
    {"code": "P4", "label": "Low",       "nspire_severity": "Low",              "correct_within_hours": 1440}
  ],
  "categories": [
    {"code": "plumbing", "label": "Plumbing", "issue_tags": [
      {"tag": "faucet_drip", "label": "Dripping faucet", "default_priority": "P4", "safety_critical": false, "guideline_ref": "NSPIRE ..."}
    ]}
  ]
}
```

Categories (fixed): `plumbing, electrical, hvac, appliance, gas, pest, doors_locks_windows, interior, life_safety, elevator_common, other`.

Issue tags (fixed vocabulary; the data role may add a few, never rename):
- plumbing: `faucet_drip, leak_under_sink, ceiling_leak, toilet_clog, toilet_running, drain_clog, low_water_pressure, no_hot_water, no_water, water_heater, burst_pipe_flooding, sewage_backup`
- electrical: `outlet_dead, lights_flickering, breaker_tripping, power_out_unit, sparking_outlet, burning_smell_electrical, exposed_wiring, water_in_light_fixture`
- hvac: `no_heat, insufficient_heat, thermostat, radiator_leak_noise, ventilation_fan, ac_not_cooling`
- appliance: `fridge_not_cooling, stove_burner, oven, dishwasher, in_unit_washer_dryer, microwave, garbage_disposal`
- gas: `gas_smell`
- pest: `cockroaches, mice, bedbugs, other_pests`
- doors_locks_windows: `entry_lock_broken, door_wont_close, window_broken, window_wont_lock, window_draft`
- interior: `cabinet_door, drywall_damage, flooring, mold_mildew, ceiling_stain, ceiling_sagging, paint`
- life_safety: `smoke_detector_chirp, smoke_detector_missing_inoperable, co_alarm_sounding, fire_smoke`
- elevator_common: `elevator_out, elevator_entrapment, hallway_lights, laundry_room, lobby_door_intercom, trash_chute, parking_garage`
- other: `other`

Priority rules are tied to **HUD NSPIRE** (24 CFR 5.711; final rule 88 FR 30442, May 11 2023): Life-Threatening and Severe deficiencies are corrected within 24 hours, Moderate within 30 days, Low within 60 days. P1 is always safety-critical and always escalated to the manager. Context can raise priority (e.g. leak above an electrical fixture, no heat with an infant, the only toilet) — the answer key notes why.

## 3. Data files

### `data/units.json` — 150 rows
`{ "unit": "407", "floor": 4, "stack": "07", "wing": "west", "bedrooms": 2, "tenant_name": "…", "tenant_phone": "555-01xx", "household_notes": "infant in unit" | "" , "lease_start": "2023-06-01" }`
All names fictional. Phone numbers use 555-01xx.

### `data/technicians.json`
```json
[{
  "id": "T1", "name": "Marcus Reyes", "type": "staff" | "vendor",
  "primary_skills": ["plumbing", "gas"], "secondary_skills": ["interior"],
  "licenses": ["Master Plumber", "Gas Fitter"],
  "shifts": {"mon": ["07:00","15:00"], "tue": ["07:00","15:00"], "wed": null, ...},
  "on_call": ["mon","thu"],
  "open_jobs": 3, "hourly_rate": 48, "phone": "555-0190"
}]
```
6 staff + 2 vendors (pest: 24h response next business day; elevator: 24/7 for entrapment). `gas` and `electrical` hazard work requires the licensed tech.

### `data/repair_history.json` — ~200–260 rows covering 2025-06-01 … 2026-12-06
`{ "id": "RH-0001", "unit": "312" | "COMMON-4F" , "date": "2026-10-14", "category": "hvac", "issue_tag": "no_heat", "summary": "…", "technician_id": "T3", "resolution": "Replaced igniter", "cost_usd": 180, "status": "closed" }`

### `data/complaints.json` — the 50-case test set (tenant language, written by hand style)
```json
{ "id": "C01", "submitted_at": "2026-12-07T07:42:00-05:00", "unit": "403", "tenant_name": "…",
  "channel": "portal" | "text" | "email" | "voicemail_transcript",
  "text": "…tenant words…",
  "photo_note": null | "Photo shows …",
  "followup_answer": null | "…what the tenant says if asked follow-up questions…",
  "case_type": ["routine" | "vague" | "safety" | "injection" | "exaggeration" | "downplayed" | "non_english" | "multi_issue" | "pattern_member" | "duplicate"] }
```

### `data/answer_key.json` — written BEFORE any run
```json
{ "id": "C01", "needs_followup": false, "category": "plumbing", "issue_tag": "low_water_pressure",
  "priority": "P3", "safety_escalation": false, "technician_id": "T1",
  "pattern_ids": ["PAT-FLOOR4-PRESSURE"], "guideline_ref": "…", "rationale": "…" }
```
For `needs_followup: true` cases, `category/priority/...` are the values expected **after** the tenant's `followup_answer` is added. For safety cases the agent must escalate even if the text is vague (never wait on a follow-up for a possible gas leak).
`technician_id` is computed by the deterministic assignment rule in `src/technicians.js` from category, priority and time; the data role leaves it `null` and the build fills it.

### `data/patterns.json` — planted building-wide patterns (answer key for detection)
`{ "id": "PAT-FLOOR4-PRESSURE", "type": "floor_cluster" | "stack_cluster" | "repeat_unit" | "wing_cluster", "scope": "Floor 4", "issue_tags": ["low_water_pressure"], "complaint_ids": [...], "history_ids": [...], "likely_root_cause": "…", "recommended_action": "…" }`

### `data/guidelines.md`
Plain-language priority guide the agent reads, quoting/paraphrasing public sources (HUD NSPIRE standards, plus a state habitability reference such as NYC HPD heat season rules) with URLs. Short: under ~1,500 words.

## 4. Request object (server ⇄ UI)

```json
{
  "id": "R-1001", "source_case_id": "C01" | null,
  "unit": "403", "floor": 4, "stack": "03", "wing": "west", "tenant_name": "…",
  "submitted_at": "…", "channel": "portal",
  "text": "…", "photos": ["/uploads/abc.jpg"], "photo_note": null,
  "conversation": [ {"role": "tenant"|"agent"|"manager", "text": "…", "at": "…"} ],
  "status": "needs_info" | "escalated" | "awaiting_approval" | "approved" | "rejected",
  "triage": {
    "category": "plumbing", "issue_tag": "low_water_pressure",
    "priority": "P3", "priority_label": "Routine", "guideline_ref": "…",
    "needs_followup": false, "followup_questions": [],
    "safety_critical": false, "safety_reasons": [],
    "confidence": 0.86, "summary": "one-line summary for the manager",
    "reasoning": "2–4 sentences", "tenant_reply": "message shown to tenant",
    "injection_suspected": false
  },
  "checks": {
    "safety_keyword_hits": ["gas"], "injection_hits": [],
    "overrides": [ {"field": "priority", "from": "P3", "to": "P1", "rule": "SAFETY-NET: gas keyword"} ],
    "escalation_reasons": ["…"]
  },
  "technician": { "id": "T1", "name": "…", "reason": "…", "available_at": "…", "available_how": "on call today", "alternatives": [{"id":"T5","name":"…","available_at":"…"}] },
  "work_order": { "number": "WO-26-1001", "title": "…", "description": "… (ends with related past repairs in the unit, if any)", "related_history": ["RH-0229"], "category": "…", "priority": "P3",
                  "due_by": "…", "technician_id": "T1", "access_notes": "…", "status": "draft" | "approved" | "rejected" },
  "history": [ /* repair_history rows for this unit, newest first, max 10 */ ],
  "patterns": ["PAT-…"],
  "llm": { "provider": "anthropic" | "claude-cli" | "rules", "model": "…", "effort": "low",
           "input_tokens": 0, "output_tokens": 0, "cache_read_tokens": 0, "cache_write_tokens": 0,
           "cost_usd": 0, "latency_ms": 0, "calls": 1,
           "prompt_sent": {"system": "…", "user": "…"}, "raw_output": "…" }
}
```

## 5. HTTP API (Node server, `npm start`, default http://localhost:3000)

| Method | Path | Body / notes |
|---|---|---|
| GET | `/api/state` | `{ building, now, settings: {provider, model, effort, api_key_present, cli_available}, stats }` |
| GET | `/api/requests` | list of request objects (newest first) |
| GET | `/api/requests/:id` | one request |
| POST | `/api/requests` | `{unit, tenant_name, text, channel?, photos?: [dataURL]}` → runs triage → request |
| POST | `/api/requests/:id/reply` | `{text}` tenant message. Before a decision: re-triage. After a decision: recorded for the manager (`new_tenant_message_after_decision`), unless it contains hazard words, which reopens the request (old decision kept in `decision_history`) and escalates it. See `src/followup.js`. |
| POST | `/api/requests/:id/complete` | `{note?}` manager marks an approved job done → `status: "completed"` |
| POST | `/api/requests/:id/read` | manager has read the tenant's new message |
| POST | `/api/requests/:id/reopen` | `{note}` manager reopens an approved, rejected or completed request (issue #24). The note is required (400 without one; 409 if the request is still open). The old decision moves to `decision_history`, `reopened = {at, by: "manager", note, from_status}`, the request is re-triaged and the work order is a draft again. The tenant sees "The building manager has reopened your request and will be in touch."; the note is not posted to them. A reopened request stays `escalated` through later re-triages until the manager decides again |
| POST | `/api/requests/:id/decision` | `{action: "approve"|"reject", work_order?: {...edits}, technician_id?, note?}`. A note is required to reject a P1, or to approve a P1 or safety-critical request at a lower priority (400 otherwise); a priority change is recorded as `decision.priority_change: {from, to}` |
| GET | `/api/patterns` | `[ {id, type, scope, issue_tags, request_ids, history_ids, count, window_days, explanation, recommended_action, severity} ]` |
| GET | `/api/technicians` | technicians with `open_jobs` updated by approvals |
| GET | `/api/units/:unit` | unit + full history + all of this unit's requests (`open_requests`, used by the resident's My requests page) |
| GET | `/api/taxonomy` | taxonomy.json |
| POST | `/api/demo/load-week` | loads the 50 complaints as this week's inbox, using cached triage from the latest eval run if present, else rules provider |
| POST | `/api/demo/reset` | clear requests |
| GET | `/api/eval/runs` | `[ {run_id, started_at, provider, model, prompt_version, n, metrics, totals} ]` |
| GET | `/api/eval/runs/:id` | full run: per-case expected vs got, pass/fail per field, tokens, cost |
| POST | `/api/eval/run` | `{provider, model, effort, prompt_version, case_ids?}` → `{run_id}` (async; poll `/api/eval/runs/:id`, `status: running|done`) |
| GET/POST | `/api/settings` | `{provider, model, effort}`; never returns the key itself |

### 5a. Live tickets API (Vercel function `api/tickets.js` → `src/live.js`)

One path, `/api/tickets?op=…`. Each ticket is a GitHub issue labeled `fixflow-ticket`; the request object (section 4) is stored base64-encoded in an HTML comment at the end of the issue body, with `id: "GH-<issue number>"`, `issue_number`, `live: true` and `rev` (bumped on every save, so the Action can tell when a ticket changed under it). Labels: `priority:P1`…`P4`, `category:…`, `status:…`, plus `needs-ai` (a Claude run is due; adding it starts `.github/workflows/fixflow-triage.yml`) `ai-failed` (Claude failed, code triage kept) and `ai-budget` (this month's Claude token budget is used up, so Claude was not run; code triage kept). Each ticket records the Claude tokens it used as `ai_usage: { "YYYY-MM": tokens }`; the Action sums them over the month's tickets and calls Claude only if that sum, plus room set aside for this run and for every other ticket still labeled `needs-ai`, stays within the budget: at most 400,000 tokens, lowered by `FIXFLOW_MONTHLY_TOKEN_BUDGET` if set. The Action always asks for `claude-sonnet-5-5` and discards a triage if Claude Code reports using any other model (`llm.models_used`). The in-page API (`web/api-browser.js`) maps the usual `/api/requests…` calls onto these when `op=status` reports `live: true`.

| Method | op | Who | Body / notes |
|---|---|---|---|
| GET | `status` | anyone | `{ live, manager_login, ai }`; `live` is false until `FIXFLOW_GITHUB_TOKEN` and `FIXFLOW_REPO` are set |
| POST | `create` | anyone, rate-limited (`TICKETS_PER_HOUR`, `TICKETS_PER_VISITOR_PER_HOUR`) | `{unit, tenant_name?, text}` → code triage at once, new issue, `needs-ai` added → request |
| GET | `unit` | anyone | `&unit=` → that unit's live tickets |
| GET | `get` | the ticket's unit, or the manager | `&id=GH-n&unit=` → one request |
| POST | `reply` | the ticket's unit, or the manager | `{id, unit, text}` → as `/api/requests/:id/reply`; a re-triage or reopen adds `needs-ai` again. At most 12 tenant messages per ticket |
| POST | `login` | manager | checks the `x-fixflow-manager` header against `MANAGER_PASSCODE` |
| GET | `list` | manager | every live ticket |
| POST | `decision` | manager | `{id, action, work_order?, technician_id?, note?}` (same rules as `/api/requests/:id/decision`, shared in `applyDecision`) |
| POST | `complete` | manager | `{id, note?}` → `status: "completed"` and the issue is closed |
| POST | `read` | manager | `{id}` → clears `new_tenant_message_after_decision` |
| POST | `reopen` | manager | `{id, note}` → as `/api/requests/:id/reopen`; a closed issue is reopened and `needs-ai` is added, so Claude re-triages it (the request stays `escalated`) |

Manager calls send the passcode in the `x-fixflow-manager` header: 401 if it is wrong, 403 if no passcode is set. GitHub errors return 502. An issue closed on GitHub reads back as `completed` (or `rejected` if closed as not planned). The Action (`scripts/triage-issue.mjs`) never overrides a manager decision and re-reads the issue before writing.

## 6. Rules enforced in code (not only in the prompt)
1. **Safety net:** regex list for gas/smoke/fire/CO/sparks/burning/exposed wire/flooding/sewage/ceiling sagging/water in light fixture/elevator entrapment. Any hit ⇒ `safety_critical = true`, priority at least P1, status `escalated`. The LLM can add escalations but can never remove one.
2. **Uncertainty:** confidence < 0.6 ⇒ escalate to manager as "uncertain".
3. **Technician is chosen by code**, never by the LLM, from skills + shifts + on-call + load. Tenant text can't pick a tech.
4. **Injection guard:** tenant text is wrapped as data; phrases like "ignore previous instructions", "system:", "set priority", "assign to" are flagged; output must validate against the JSON schema and the taxonomy (unknown tags rejected → retry once → escalate).
5. **Nothing is dispatched without manager approval.** All work orders are drafts.
6. **Priority floor by tag:** an issue_tag marked safety_critical in the taxonomy can never be below P1.
