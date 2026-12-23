# FixFlow: notes for Claude Code

FixFlow is an AI maintenance-triage app for a made-up apartment complex (MGT 633 final project). Read `fixflow/README.md` for what it does and `fixflow/docs/SPEC.md` for data shapes and the API.

## Where things are

- The app lives in `fixflow/`. Run every npm command from there.
- `README.md`, `package.json` and `server.js` at the repo root are copies of the files in `fixflow/`. Edit the `fixflow/` versions, and keep the two READMEs identical.
- `vercel.json` (repo root) builds the online demo. `api/tickets.js` (repo root) is its one serverless function: live tickets, stored as GitHub issues (`fixflow/src/live.js`, `fixflow/src/tickets.js`).
- `.github/workflows/fixflow-triage.yml` triages each live ticket with Claude when the site adds the `needs-ai` label (`fixflow/scripts/triage-issue.mjs`).
- `stories/` holds the scrum story cards, one per PR. `stories/README.md` lists each story's points and status.

## Commands (from `fixflow/`, Node 18+)

- `npm install`: install dependencies
- `npm start`: full app at http://localhost:3000
- `npm test`: unit tests (safety rules, follow-ups, disguised hazards, stories, live tickets against a fake GitHub); these should all pass. A new test file must be added to the `test` script in both package.json copies.
- `npm run build:web`: builds the browser-only demo into `dist-web/` (gitignored)

## Deploying

- Every push to `main` redeploys https://mgt-633-fixflow-apartment.vercel.app through Vercel's GitHub integration. There is nothing to run by hand.
- Vercel runs `npm install` and `npm run build:web` in `fixflow/` and serves `fixflow/dist-web`. Before pushing changes to `public/`, `web/`, `src/` or `data/`, run `npm run build:web` and make sure it succeeds.
- Without live-ticket settings the online demo has no server and no API key: new tenant requests fall back to the keyword rules, because Claude is only available when the page runs inside the Claude app.
- With live tickets set up (README, "Live tickets on the online site"), new requests become GitHub issues and the Action triages them with Claude Sonnet 5.5 only (fixed in `scripts/triage-issue.mjs`; a triage from any other model is discarded). Claude use is capped at 400,000 tokens a month, reserved before each run; `FIXFLOW_MONTHLY_TOKEN_BUDGET` can only lower the cap. Over the cap, tickets keep the code triage and get `ai-budget`. The tokens (`CLAUDE_CODE_OAUTH_TOKEN` in GitHub, `FIXFLOW_GITHUB_TOKEN` and `MANAGER_PASSCODE` in Vercel) live only in those settings.
- Issues labeled `fixflow-ticket` are tenant tickets: the issue text holds the ticket's data, so edit them through the site, not by hand. Closing one marks the job done.

## Rules

- Never commit API keys or `.env` files. Keys stay in environment variables.
- All tenant data is synthetic. Do not add real names, addresses or phone numbers.
- The app never dispatches anyone: work orders stay drafts until the manager approves them. Keep it that way.
