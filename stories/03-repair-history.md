# [3 SP] Check the unit's repair history during triage

**Story points:** 3

## User story

As a property manager, I want each request checked against the unit's past repairs, so that repeat failures get noticed and the technician knows what was tried before.

## Acceptance criteria

- [x] Triage looks up the unit's past repairs related to the new problem.
- [x] A repeat problem in the same unit within a set time window is flagged.
- [ ] Relevant history appears in the draft work order. *(Not yet: the history is shown to the manager next to the draft and sent to the AI, but it is not written into the work order itself.)*

## Source

Team proposal.

## Related code

- `fixflow/data/repair_history.json`
- `fixflow/src/triage.js`
- `fixflow/src/patterns.js` (repeat-unit clusters)
