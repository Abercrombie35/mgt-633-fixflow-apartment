# FixFlow — AI maintenance triage for Maple Court Apartments

An AI assistant that does the intake-and-triage part of a property manager's job: it reads a tenant's maintenance request (and photos), asks follow-up questions when key details are missing, checks the unit's repair history, assigns a category and a priority tied to public HUD NSPIRE standards, recommends an available technician, drafts a work order for the manager's approval, and flags recurring problems that may be building-wide. Safety-critical or uncertain cases go straight to the manager.

MGT 633 Final Project — **Path C** (a real web app outside the Claude window). All data is made up.

**Live demo:** https://mgt-633-fixflow-apartment.vercel.app

## Run it (about 2 minutes)

You need **Node.js 18 or newer** (`node --version`).

```bash
cd fixflow
npm install          # installs the one dependency, the official Anthropic SDK
npm start            # then open http://localhost:3000
```

Then open the **⋯** menu and click **Load this week's requests** (120) to fill the inbox, or click **Tenant app** to report a problem as a resident.

### Two sides of the app

- **Tenant app** (residents): report a problem by category, then follow it on **My requests**: ongoing and completed requests, past repairs in the apartment, and a conversation on each request. A follow-up message after the manager has decided is passed to the manager without changing the work order, unless it mentions a hazard (gas, smoke, sparks, flooding…), which reopens the request as an emergency.
- **Manager** (Requests, Building, Technicians, Test bench, Settings): every request triaged and checked, a draft work order to approve, **Mark job done** when the repair is finished, and new tenant messages flagged under **Needs you now**.

### Online demo

`npm run build:web` writes a single-page version (`dist-web/`) that runs in the browser with no server and no API key.

- **On Vercel** (the live demo link above) no AI is connected. New requests from the Tenant app are triaged by the keyword rules (the `rules` provider below), with the same safety rules, technician choice and pattern checks as the full app. The week's 120 requests and the Test bench show recorded results from the full app's final run with Claude.
- **Opened inside the Claude app**, the same page triages new requests with Claude on the viewer's own Claude account.

### Choose how the AI runs (Settings screen)

| Provider | What you need | Notes |
|---|---|---|
| `claude-cli` — Claude Code on your own login | Claude Code installed and logged in (`claude` works in your terminal) | Fine for a prototype and demo on your own laptop. Not a launch. Photos are not sent in this mode (only their text description). |
| `anthropic` — your own API key | `export ANTHROPIC_API_KEY=...` in the terminal **before** `npm start` (or run `ant auth login`) | Optional and at your own cost: set a spending limit in the Anthropic Console. The key stays on the server and is never sent to the browser. Photos are analyzed. |
| `rules` — no AI | nothing | Keyword baseline used for the before/after comparison and offline demos. |

**What we chose and why:** `claude-cli` for building, the demo and every recorded test run: it needs no API key, so there is no key to leak and no separate bill for a class prototype. A real launch would use `anthropic` with a key held on the server, because it analyzes photos and does not depend on one person's login. Either way the key is read from an environment variable, never committed and never sent to the browser.

Defaults: model `claude-opus-5-5`, effort `low`, prompt `v2`. You can also set `FIXFLOW_PROVIDER`, `FIXFLOW_MODEL`, `FIXFLOW_EFFORT`, `PORT` as environment variables.

## Run the test bench

From the app's **Test bench** screen, or from the terminal:

```bash
npm run eval -- --provider claude-cli --model claude-opus-5-5 --effort low --prompt v2
npm run eval -- --provider claude-cli --prompt v1          # the "before" prompt
npm run eval -- --provider rules                           # no-AI baseline
npm run eval -- --provider anthropic --cases C01,C07,C33   # a few cases only
```

Each run writes `results/runs/<run_id>.json` (everything, including the exact prompts and raw outputs) and `<run_id>.md` (the results table for the report appendix).

## What each file is

| Path | What it is |
|---|---|
| `server.js` | Web server + JSON API. Serves `public/`. |
| `src/triage.js` | The pipeline: prompt → model → validation → code rules → technician → draft work order. |
| `src/prompt.js` | System prompt (v1 baseline and v2 full) and the JSON output schema. **Key AI instructions for the report appendix.** |
| `src/rules.js` | Rules enforced in code: safety net, priority floor, injection flags, low-confidence escalation, follow-up limit, tenant safety instructions. |
| `src/technicians.js` | Deterministic technician recommendation (skills, licenses, shifts, on-call, workload). |
| `src/patterns.js` | Building-wide pattern detection (floor, wing, stack, repeat-unit clusters). |
| `src/afterhours.js` | What happens outside office hours: phone the on-call tech and the manager, tell the tenant who is coming and the 24-hour number. |
| `src/followup.js` | Tenant messages on existing requests (re-triage, record, or reopen on new hazards) and "job done". |
| `src/llm.js` | Model providers (Anthropic API, Claude Code CLI, rules) and token/cost accounting. |
| `src/baseline.js` | The no-AI keyword classifier. |
| `src/eval.js`, `eval/run_eval.js` | Test bench and scoring. |
| `public/` | The web app (plain HTML/CSS/JS, no build step). |
| `web/` | Build script for the browser-only online demo. |
| `test/` | Unit tests (`npm test`): safety rules, disguised hazards, after-hours and follow-up handling. |
| `labeling/` | Human labeling kit: label the cases blind in `label-cases.html`, then `python3 eval/agreement.py`. |
| `data/` | Synthetic building data, the 120 test complaints (photos in `data/photos/`), the answer key, planted patterns, priority guidelines. See `data/README.md`. |
| `docs/PRODUCT_PLAN.md` | Product plan: user, scope, flows, metrics, milestones, cost and launch plan. |
| `docs/SPEC.md` | Build contract: data shapes and API. |
| `docs/RESULTS.md` | Measured results from real runs (accuracy, tokens, cost). |
| `results/` | Eval runs and the app's saved state (safe to delete). |

## Safety and privacy

- No real tenant data: every name, unit and complaint is invented.
- No API keys in any file. Never commit or submit a key.
- The app never dispatches anyone: every work order is a draft until the manager approves it.
- This is a class prototype, not a substitute for 911 or a 24/7 emergency line.
