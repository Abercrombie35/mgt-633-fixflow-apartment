# [5 SP] Catch photos that contradict the description

**Story points:** 5

## User story

As a property manager, I want the app to notice when the photo and the words disagree, so that a "small drip" with a photo of a flooded kitchen isn't treated as routine.

## Acceptance criteria

- [ ] Trap cases are planted: "small drip" with a flooded-kitchen photo, and "huge leak" with a photo of a damp paper towel.
- [ ] Mismatches are flagged for the manager, and triage follows the more serious reading.
- [ ] Photos are the team's own or free to use, with no people in them.
- [ ] Photo token costs are counted separately in the cost section.

## Source

Instructor feedback #4.

## Related code

- `fixflow/data/photos/`: the C56 and C57 trap photos (drawn stand-ins for now; see its README)
- `fixflow/src/prompt.js`: photo rule R12 and the `photo_mismatch` output field
- `fixflow/src/triage.js`: records a mismatch only when a photo is attached
- `fixflow/src/eval.js`: scores the photo-mismatch cases on the test bench
