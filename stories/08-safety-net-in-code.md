# [8 SP] Safety net in code for gas, electrical and flooding

**Story points:** 8

## User story

As a property manager, I want every safety-critical request sent straight to me by a rule in code, so that safety never depends on the AI noticing.

## Acceptance criteria

- [ ] A check in code escalates gas, electrical, flooding, fire and carbon monoxide cases whatever the AI says.
- [ ] It catches hazards described without the obvious words, e.g. "a rotten egg smell" or "the outlet is warm and buzzing".
- [ ] Unit tests cover these disguised hazards.
- [ ] The AI can never close or lower the priority of these cases.

## Source

Team proposal; instructor feedback #2.

## Related code

- `fixflow/src/rules.js`
- `fixflow/test/rules.test.js`
- `fixflow/test/disguised.test.js`
