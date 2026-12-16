# Story cards

One card per scrum story, each with its pull request. Story points are in the title. In finished stories the met criteria are ticked; a criterion that is not fully met stays unticked with a note. The "Status" note on each PR has the details.

| # | Story | Points | Status | PR |
|---|---|---|---|---|
| 1 | [Tenant submits a maintenance request with photos](01-tenant-intake.md) | 3 | Done | [#1](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/1) |
| 2 | [Ask a follow-up question when a complaint is too vague](02-vague-complaint-follow-up.md) | 5 | Done | [#2](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/2) |
| 3 | [Check the unit's repair history during triage](03-repair-history.md) | 3 | Done, except history in the work order (see card) | [#3](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/3) |
| 4 | [Assign category and priority from public HUD NSPIRE guidelines](04-category-and-priority.md) | 5 | Done | [#4](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/4) |
| 5 | [Recommend a technician using rules in code](05-technician-rules-in-code.md) | 5 | Done, except a booking calendar (see card) | [#5](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/5) |
| 6 | [Draft a work order for the manager's approval](06-draft-work-order.md) | 3 | Done | [#6](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/6) |
| 7 | [Detect building-wide patterns and measure false alarms](07-building-wide-patterns.md) | 8 | Done | [#7](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/7) |
| 8 | [Safety net in code for gas, electrical and flooding](08-safety-net-in-code.md) | 8 | Done | [#8](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/8) |
| 9 | [After-hours emergencies: tell the tenant right away who to call](09-after-hours-emergencies.md) | 5 | Done | [#9](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/9) |
| 10 | [Resist tenants who game the priority](10-priority-gaming.md) | 3 | Done; the demo video is not checked (see card) | [#10](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/10) |
| 11 | [Catch photos that contradict the description](11-photo-traps.md) | 5 | Open: built, but the two trap photos are drawn stand-ins, not real photos | [#11](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/11) |
| 12 | [Build the synthetic test data](12-synthetic-test-data.md) | 8 | Open: built, except the same two stand-in photos | [#12](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/12) |
| 13 | [Answer key labeled independently by two teammates](13-answer-key-two-labelers.md) | 5 | Open: not started (no teammate labels yet) | [#13](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/13) |
| 14 | [Test bench: score the AI against the answer key](14-test-bench.md) | 8 | Done | [#14](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/14) |
| 15 | [Fairness test: does writing style change priority?](15-fairness-test.md) | 5 | Done | [#15](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/15) |
| 16 | [Decide and document how the AI runs inside the app](16-how-the-ai-runs.md) | 2 | Done | [#16](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/16) |
| 17 | [Market research and a property-manager interview](17-market-research-interview.md) | 3 | Open: not started (no interview yet) | [#17](https://github.com/Abercrombie35/mgt-633-fixflow-apartment/pull/17) |

**Total:** 84 points, 63 done and 21 open.

The tests for each finished story are in `fixflow/test/story-NN-*.test.js` and run with `npm test` in `fixflow/`.
