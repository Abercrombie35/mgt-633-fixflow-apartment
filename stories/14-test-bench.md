# [8 SP] Test bench: score the AI against the answer key

**Story points:** 8

## User story

As the team, I want a repeatable test run, so that we can show how well the agent does and compare prompt versions.

## Acceptance criteria

- [x] Scores follow-up decisions, category, priority, technician, pattern detection and safety escalation (safety must be 100%).
- [x] Records tokens and cost for every run, with photos counted separately.
- [x] Compares against a no-AI keyword baseline (before/after).
- [x] Saves results for the report.

## Source

Team proposal; instructor feedback #4 and #6.

## Related code

- `fixflow/src/eval.js`
- `fixflow/eval/run_eval.js`
- `fixflow/src/baseline.js`
- `fixflow/docs/RESULTS.md`
