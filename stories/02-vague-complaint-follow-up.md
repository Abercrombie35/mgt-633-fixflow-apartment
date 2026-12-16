# [5 SP] Ask a follow-up question when a complaint is too vague

**Story points:** 5

## User story

As a property manager, I want the app to ask the tenant for missing details, so that I don't spend my morning calling tenants back.

## Acceptance criteria

- [x] A vague complaint gets one targeted follow-up question instead of a guess.
- [x] Follow-up questions are capped by a limit in code, so tenants are not interrogated.
- [x] Demo: two tenants both start with "water on the floor".
- [x] Tenant A ("small puddle under the sink, I wiped it up yesterday and it's back") ends with a work order the manager can approve.
- [x] Tenant B ("it's coming through the ceiling light") reaches the manager immediately, even if the tenant never answers another question.

## Source

Team proposal; instructor feedback #1.

## Related code

- `fixflow/src/followup.js`
- `fixflow/src/rules.js` (follow-up limit)
- `fixflow/src/prompt.js`
