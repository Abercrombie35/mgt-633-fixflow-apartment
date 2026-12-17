# [5 SP] Answer key labeled independently by two teammates

**Story points:** 5

## User story

As the team, I want an answer key that doesn't reflect just one person's opinion, so that the AI's score means something.

## Acceptance criteria

- [ ] About 50 or more complaints are labeled blind by two teammates, with priorities tied to public guidelines.
- [ ] Agreement on priority is recorded before disagreements are resolved, as a benchmark for the AI.
- [ ] Cases the labelers disagreed on become "needs her judgment" cases.
- [ ] Where more than one answer is reasonable (e.g. two suitable technicians), the key accepts any of them.

## Source

Team proposal; instructor feedback #5.

## Related code

- `fixflow/labeling/`
- `fixflow/eval/agreement.py`
- `fixflow/docs/LABEL_AGREEMENT.md`
- `fixflow/data/answer_key.json`
