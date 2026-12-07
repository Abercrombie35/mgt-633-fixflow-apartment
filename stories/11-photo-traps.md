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

- `fixflow/src/photos.js`
- `fixflow/data/photo_qa.json`
- `fixflow/data/photos/` (currently missing from the repo)
