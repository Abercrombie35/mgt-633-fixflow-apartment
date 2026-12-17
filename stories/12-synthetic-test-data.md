# [8 SP] Build the synthetic test data

**Story points:** 8

## User story

As the team, I want realistic made-up data, so that we can build and test without real tenant records.

## Acceptance criteria

- [ ] Complaints are written by hand in realistic tenant language, including deliberately tricky ones.
- [ ] Units, repair records and technician schedules are synthetic, with building-wide patterns planted in them.
- [ ] The data set includes sample photos and public maintenance and habitability guidelines.
- [ ] It contains no real personal data.

## Source

Team proposal.

## Related code

- `fixflow/data/`
- `fixflow/data/build_data.py`
- `fixflow/data/validate.py`
