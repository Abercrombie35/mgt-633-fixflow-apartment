# [5 SP] Fairness test: does writing style change priority?

**Story points:** 5

## User story

As a tenant who writes in short, broken English or another language, I want the same priority as a fluent writer with the same problem, so that the app doesn't push me to the back of the line.

## Acceptance criteria

- [ ] Groups of complaints state the same facts in fluent English, broken English and another language.
- [ ] Priorities and follow-up behavior are compared within each group, and any gap is reported.
- [ ] The report has a "beyond the user" section on who gains and who loses when software decides whose repair comes first.

## Source

Instructor feedback #7.

## Related code

- `fixflow/data/README.md` (fairness groups C64-C72)
- `fixflow/docs/RESULTS.md` (section 7)
