# [2 SP] Decide and document how the AI runs inside the app

**Story points:** 2

## User story

As the team, I want to choose how the live AI runs (Path C), so that tenants get follow-up questions in real time.

## Acceptance criteria

- [ ] Choose between Claude Code on our own login and our own API key, and write down why.
- [ ] API keys are never committed or sent to the browser.
- [ ] The README explains the setup.
- [ ] The README also notes that the Vercel demo has no live AI and falls back to keyword rules.

## Source

Instructor feedback #8.

## Related code

- `fixflow/src/llm.js`
- `fixflow/README.md` (Choose how the AI runs)
