# [5 SP] Recommend a technician using rules in code

**Story points:** 5

## User story

As a property manager, I want the app to recommend an available technician with the right skills, so that I can approve assignments without checking schedules by hand.

## Acceptance criteria

- [ ] The recommendation is made by code, not by the AI.
- [ ] Code checks skills, licenses, shifts, on-call days and current workload.
- [ ] No technician is double-booked.
- [ ] When two technicians are equally valid, the answer key accepts either.

## Source

Team proposal; instructor feedback #5 and #8.

## Related code

- `fixflow/src/technicians.js`
- `fixflow/data/technicians.json`
