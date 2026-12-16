# [8 SP] Detect building-wide patterns and measure false alarms

**Story points:** 8

## User story

As a property manager, I want to be alerted when several requests point to one shared cause, so that I fix the root problem instead of patching units one by one.

## Acceptance criteria

- [ ] The app flags clusters by floor, wing, pipe stack and repeat unit (e.g. three units on one floor reporting low water pressure in the same week).
- [ ] Every planted pattern in the test data is detected.
- [ ] Planted decoys, complaints that sound similar but are unrelated, do not trigger an alert.
- [ ] Hits and false alarms are reported separately.

## Source

Team proposal; instructor feedback #6.

## Related code

- `fixflow/src/patterns.js`
- `fixflow/data/patterns.json`
