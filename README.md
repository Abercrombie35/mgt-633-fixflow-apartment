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

- **Tenant app** (residents): report a problem by category, then follow it on **My requests**: ongoing and completed requests, past repairs in the apartment, and a conversation on each request. A follow-up message after the manager has decided is passed to the manager without changing the work order, unless it mentions a hazard (gas, smoke, sparks, flooding…), which reopens the request as an emergency. The manager can also reopen a decided request, with a note saying why.
- **Manager** (Requests, Building, Technicians, Test bench, Settings): every request triaged and checked, a draft work order to approve, **Mark job done** when the repair is finished, and new tenant messages flagged under **Needs you now**.

### Online demo

`npm run build:web` writes a single-page version (`dist-web/`) that runs in the browser with no server and no API key.

- **On Vercel** (the live demo link above) no AI is connected inside the page. New requests from the Tenant app are triaged by the keyword rules (the `rules` provider below), with the same safety rules, technician choice and pattern checks as the full app. The week's 120 requests and the Test bench show recorded results from the full app's final run with Claude.
- **On Vercel with live tickets turned on** (see [Live tickets on the online site](#live-tickets-on-the-online-site)), each new tenant request is saved as a GitHub issue in this repository, and Claude triages it in a GitHub Action about a minute later. Until the settings below are added, the site behaves as in the first bullet.
- **Opened inside the Claude app**, the same page triages new requests with Claude on the viewer's own Claude account.

### Choose how the AI runs (Settings screen)

| Provider | What you need | Notes |
|---|---|---|
| `claude-cli` — Claude Code on your own login | Claude Code installed and logged in (`claude` works in your terminal) | Fine for a prototype and demo on your own laptop. Not a launch. Photos sent with a new request are analyzed too. |
| `anthropic` — your own API key | `export ANTHROPIC_API_KEY=...` in the terminal **before** `npm start` (or run `ant auth login`) | Optional and at your own cost: set a spending limit in the Anthropic Console. The key stays on the server and is never sent to the browser. Photos are analyzed. |
| `rules` — no AI | nothing | Keyword baseline used for the before/after comparison and offline demos. |

**What we chose and why:** `claude-cli` for building, the demo and every recorded test run: it needs no API key, so there is no key to leak and no separate bill for a class prototype. A real launch would use `anthropic` with a key held on the server, because it analyzes photos and does not depend on one person's login. Either way the key is read from an environment variable, never committed and never sent to the browser.

Defaults: model `claude-opus-5-5`, effort `low`, prompt `v2` (live tickets on the online site use `claude-sonnet-5-5`; see below). You can also set `FIXFLOW_PROVIDER`, `FIXFLOW_MODEL`, `FIXFLOW_EFFORT`, `PORT` as environment variables.

## Live tickets on the online site

### In short

- **The website now takes real maintenance requests.** Before, the online site was a demo that sorted requests with simple keyword rules. Now every request a tenant submits is saved as a ticket in our private GitHub project, and Claude reviews each one automatically. Nobody has to run or watch anything.
- **Tenants get help right away, and Claude reviews within about a minute.** When a request comes in, the tenant immediately sees any safety steps (for example, "leave the apartment and call the gas company"). About a minute later Claude reads the request and sets its category and priority (P1 emergency to P4 routine). It also suggests a technician and drafts a work order. Built-in safety rules can't be overridden, so a gas leak always stays top priority.
- **Claude keeps working as the tenant replies.** If details are missing, Claude asks the tenant a follow-up question on the ticket. When the tenant answers, Claude reviews the ticket again with the new information. If a later reply mentions a new hazard, such as smoke, sparks or flooding, the ticket reopens as an emergency. Tenants follow their requests on "My requests" by entering their unit number.
- **The manager signs in with a passcode.** On the website, the manager clicks **Manager sign-in** in the banner at the top and enters the team passcode (shared privately, never written in this repository). They then see the live tickets in the Requests inbox, marked "Live ticket". Urgent tickets and new tenant messages are flagged for the manager's attention.
- **The manager makes every decision.** Claude only drafts the work order; nobody is sent out until the manager approves it. The manager can approve, edit or reject the draft, then click **Mark job done** when the repair is finished, which closes the ticket. The team can also see every ticket, with Claude's notes, in the project's GitHub Issues list. The form reminds visitors that this is a class demo and not to enter real personal information.

### How it works

With live tickets on, the Vercel site takes real requests and nobody has to run anything:

1. A tenant submits a request on the site. The Vercel function `api/tickets.js` triages it at once with the code rules (safety net, technician, draft work order), so the tenant sees safety steps straight away, and files it as an issue in this repository labeled `fixflow-ticket`, `priority:…`, `category:…` and `status:…`.
2. The site adds the `needs-ai` label. That starts the GitHub Action `.github/workflows/fixflow-triage.yml`, which runs FixFlow's triage with Claude (always Claude Sonnet 5.5, on a Claude subscription token, through Claude Code with every tool turned off) and writes the result back to the issue: new labels, the draft work order, and a comment. This takes about a minute. The code safety rules still apply, so Claude cannot lower a gas leak below P1.
3. The manager signs in on the site with the manager passcode (**Manager sign-in** in the banner) and sees live tickets in the inbox next to the week's requests: approve, edit or reject the draft work order, then **Mark job done**, which closes the issue. Closing the issue on GitHub also marks the job done ("Close as not planned" marks it rejected).
4. The tenant follows the request on **My requests** by entering their unit number. A reply that answers a follow-up question or reports a new hazard starts another Claude run.

If Claude fails or the token is missing, the ticket keeps its code triage, gets the `ai-failed` label and a comment, and the run shows as failed on the Actions tab.

**Limits.** Live tickets can use at most 400,000 Claude tokens a calendar month (UTC), counting input (including cached input) and output across all tickets. Before each run the Action sets aside room for that run (30,000 tokens plus the ticket's own text; live runs have used about 11,000 to 21,000) and for every other ticket still waiting for Claude, and it calls Claude only if the month's usage plus those reservations fits under the cap, so tickets arriving together cannot push a month over. That is roughly 20 to 35 Claude reviews a month. After that, new tickets keep their instant code triage, get the `ai-budget` label and a comment, and the manager reviews them as usual; the count starts again on the 1st. The repository variable `FIXFLOW_MONTHLY_TOKEN_BUDGET` can lower the cap, never raise it. The site itself also limits new tickets to 30 an hour (5 per visitor) and 12 tenant messages per ticket.

**Which model.** Live tickets use Claude Sonnet 5.5, which costs half as much per request as Opus 5.5 and uses about the same number of tokens. On the 120-case test bench (Dec 19, `sonnet55-v4-120-dec19`) Sonnet 5.5 got 103 of 120 fully correct (86%) and sent 22 of the 23 safety cases to the manager: it missed C95, an overheating dryer with lint behind it and the vent hose off, which it rated P3. Opus 5.5 got 113 of 120 (94%) and all 23 (`opus55-v4-120-rerun-dec18`). The model is fixed in code (`LIVE_MODEL` in `scripts/triage-issue.mjs`), and after every call the Action checks which models Claude Code reports it used: a triage from any other model is thrown away (code triage kept, `ai-failed`). Changing the model takes a code change. Nothing is ever dispatched: work orders stay drafts until the manager approves them.

### One-time setup (about 10 minutes)

1. **Claude token for GitHub Actions.** On a computer with Claude Code, run `claude setup-token` and sign in with a Claude Pro, Max, Team or Enterprise account. It prints a token that lasts one year. In this repository on GitHub go to **Settings → Secrets and variables → Actions → New repository secret**, name it `CLAUDE_CODE_OAUTH_TOKEN`, and paste the token. Optional, under the **Variables** tab: `FIXFLOW_MONTHLY_TOKEN_BUDGET` lowers the monthly Claude token cap (default and maximum `400000`). The model is always Claude Sonnet 5.5; no setting changes it.
2. **GitHub token for the website.** Signed in as the account that owns this repository, go to **GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Repository access: **Only select repositories** → this repository. Permissions: **Issues: Read and write** (nothing else). Copy the token. Fine-grained tokens only reach repositories the creating account owns, so a collaborator's token will not work.
3. **Vercel settings.** In the Vercel project go to **Settings → Environment Variables** and add:

   | Name | Value |
   |---|---|
   | `FIXFLOW_GITHUB_TOKEN` | the token from step 2 |
   | `FIXFLOW_REPO` | `Abercrombie35/mgt-633-fixflow-apartment` |
   | `MANAGER_PASSCODE` | a passcode of your choice for the manager screens |
   | `TICKETS_PER_HOUR`, `TICKETS_PER_VISITOR_PER_HOUR` | optional limits on new tickets (defaults 30 and 5) |

   Then open **Deployments**, and on the latest deployment choose **⋯ → Redeploy** so the settings take effect.
4. **Check it.** Open the site: the banner at the top should start with **Live demo.** and show **Manager sign-in**. Submit a request from the Tenant app, then look at the repository's **Issues** tab (a new issue) and **Actions** tab (a run of "FixFlow Claude triage"). About a minute later the tenant page shows Claude's triage.

Notes:

- Tokens live only in GitHub and Vercel settings, never in a file. To turn live tickets off, delete `FIXFLOW_GITHUB_TOKEN` in Vercel and redeploy.
- The form is open to anyone, so it is rate-limited, and it tells tenants this is a class demo: the building is made up, nobody is dispatched, and they should not enter real personal information. Anyone who types a unit number can read that unit's live tickets.
- Live tickets have no photo upload (the Claude token path reads text only).
- Each ticket uses about a minute of GitHub Actions time (private repositories get a monthly allowance) and counts against the Claude subscription's usage limits and the monthly token budget above.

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
| `src/followup.js` | Tenant messages on existing requests (re-triage, record, or reopen on new hazards), the manager's decision, reopen and "job done". |
| `src/history.js` | The unit's repair history written into each draft work order. |
| `src/tickets.js` | Live tickets stored as GitHub issues: labels, the issue text, reading a ticket back, rate limits, the manager passcode check. |
| `src/live.js` | The live-ticket API behind the Vercel function (tenant form, tenant replies, manager decisions, job done). |
| `src/llm.js` | Model providers (Anthropic API, Claude Code CLI, rules) and token/cost accounting. |
| `src/baseline.js` | The no-AI keyword classifier. |
| `src/eval.js`, `eval/run_eval.js` | Test bench and scoring. |
| `public/` | The web app (plain HTML/CSS/JS, no build step). |
| `web/` | Build script for the browser-only online demo, and its in-page API (which switches to live tickets when they are set up). |
| `scripts/triage-issue.mjs` | Run by the GitHub Action: triages one live ticket with Claude and writes the result back to its issue. |
| `test/` | Unit tests (`npm test`): safety rules, disguised hazards, after-hours and follow-up handling, one file per story, and live tickets (against a fake GitHub in `test/helpers/`). |
| `labeling/` | Human labeling kit: label the cases blind in `label-cases.html`, then `python3 eval/agreement.py`. |
| `data/` | Synthetic building data, the 120 test complaints (photos in `data/photos/`), the answer key, planted patterns, priority guidelines. See `data/README.md`. |
| `docs/PRODUCT_PLAN.md` | Product plan: user, scope, flows, metrics, milestones, cost and launch plan. |
| `docs/SPEC.md` | Build contract: data shapes and API. |
| `docs/RESULTS.md` | Measured results from real runs (accuracy, tokens, cost). |
| `results/` | Eval runs and the app's saved state (safe to delete). |
| `../api/tickets.js` | (Repository root) The Vercel function for live tickets. |
| `../.github/workflows/fixflow-triage.yml` | (Repository root) The GitHub Action that triages live tickets with Claude. |

## Safety and privacy

- No real tenant data: every name, unit and complaint is invented.
- Live tickets on the online site are typed by visitors and stored as issues in this private repository; the form asks them not to enter real personal information.
- No API keys in any file. Never commit or submit a key.
- The app never dispatches anyone: every work order is a draft until the manager approves it.
- This is a class prototype, not a substitute for 911 or a 24/7 emergency line.
