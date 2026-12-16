# [3 SP] Draft a work order for the manager's approval

**Story points:** 3

## User story

As a property manager, I want a ready-to-approve work order for each request, so that approving a routine job takes seconds, and nothing is dispatched without me.

## Acceptance criteria

- [x] The draft includes the unit, a problem summary, category, priority, technician and access notes.
- [x] Nothing is dispatched until the manager approves.
- [x] The manager can approve the draft, and mark the job done when the repair is finished.

## Source

Team proposal.

## Related code

- `fixflow/src/triage.js`
- `fixflow/src/followup.js`
- `fixflow/public/app.js`
