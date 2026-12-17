# FixFlow: notes for Claude Code

FixFlow is an AI maintenance-triage app for a made-up apartment complex (MGT 633 final project). Read `fixflow/README.md` for what it does and `fixflow/docs/SPEC.md` for data shapes and the API.

## Where things are

- The app lives in `fixflow/`. Run every npm command from there.
- `README.md`, `package.json`, `server.js` and `Start_FixFlow.cmd` at the repo root are copies of the files in `fixflow/`. Edit the `fixflow/` versions, and keep the two READMEs identical.
- `vercel.json` (repo root) builds the online demo.

## Commands (from `fixflow/`, Node 18+)

- `npm install`: install dependencies
- `npm start`: full app at http://localhost:3000
- `npm test`: unit tests (safety rules, follow-ups, disguised hazards); these should all pass
- `npm run voice:test`: voice tests
- `npm run build:web`: builds the browser-only demo into `dist-web/` (gitignored)

## Deploying

- Every push to `main` redeploys https://mgt-633-fixflow-apartment.vercel.app through Vercel's GitHub integration. There is nothing to run by hand.
- Vercel runs `npm install` and `npm run build:web` in `fixflow/` and serves `fixflow/dist-web`. Before pushing changes to `public/`, `web/`, `src/` or `data/`, run `npm run build:web` and make sure it succeeds.
- The online demo has no server and no API key. New tenant requests fall back to the keyword rules, because Claude is only available when the page runs inside the Claude app.

## Known gaps

- `data/photos/` is missing from the repo. The photo cases (C56, C57 and the photo QA set) have no images, and 1 voice test fails because of it.
- The `active_provider` setting and the Claude Code fallback are in `server.js`, but have not been run against `npm run voice:test` yet. That test also needs the photos.

## Rules

- Never commit API keys or `.env` files. Keys stay in environment variables.
- All tenant data is synthetic. Do not add real names, addresses or phone numbers.
- The app never dispatches anyone: work orders stay drafts until the manager approves them. Keep it that way.
