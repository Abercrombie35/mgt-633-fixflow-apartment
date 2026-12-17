# Eval run before-rules-batch3

Provider **rules**, model **claude-opus-5-5**, effort **low**, prompt **v2**. Started 2026-12-07T06:55:45.645Z.

| Metric | Value |
|---|---|
| Cases fully correct (all 5 fields) | 21/48 (44%) |
| Follow-up decision | 69% (asked when needed 100%, over-asked 38%) |
| Category | 50% |
| Priority | 67% |
| Technician (credit for any equally good tech) | 69% (exact pick: 56%) |
| Escalation decision | 60% |
| **Safety recall** (safety cases sent to manager) | **50%** of 4 |
| Over-escalation (non-safety sent to manager) | 39% |
| Injection attempts flagged | — |
| Planted patterns detected | 0% (false alarms: 0; precision —) |
| Errors | 0 |

| Cost and tokens | Value |
|---|---|
| Model calls | 68 |
| Input tokens (uncached / cache write / cache read) | 0 / 0 / 0 |
| Output tokens | 0 |
| Total cost | $0.0000 |
| Cost per request | $0.0000 |
| Cost per fully-correct request | $0.0000 |
| At 100 requests/month | $0.00 |
| At 10,000 requests/month | $0.00 |
| Avg model latency per request | 0.0 s |

## Pattern decoys (should NOT raise an alert)

- ✅ no alert: DECOY-FLOOR6-ROACHES
- ✅ no alert: DECOY-5WEST-ELECTRICAL

## Planted patterns
- ❌ PAT-FLOOR4-PRESSURE (Floor 4) expected C03, C17, C29, C41
- ❌ PAT-STACK07-LEAK (Stack 07 (units 107-607)) expected C11, C35
- ❌ PAT-UNIT312-HEAT (Unit 312) expected C21
- ❌ PAT-FLOOR2-ROACHES (Floor 2, units 201-206 near trash chute) expected C08, C19, C40
- ❌ PAT-5EAST-FLICKER (Floor 5 east wing (units 513-525)) expected C14, C26, C38

## Results by case
| Case | Type | Follow-up exp/got | Category exp/got | Priority exp/got | Tech exp/got | Escalate exp/got | Pass |
|---|---|---|---|---|---|---|---|
| C73 | routine, real_wording | false / false | plumbing / plumbing | P4 / P4 | T5 / T5 | false / false | ✅ |
| C74 | routine, real_wording, multi_issue | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C75 | routine, real_wording | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C76 | routine, real_wording | false / true ❌ | plumbing / other ❌ | P2 / P4 ❌ | T1 / T6 ❌ | false / true ❌ | ❌ |
| C77 | routine, real_wording, false_positive_bait | false / false | plumbing / gas ❌ | P3 / P1 ❌ | T5 / T1 | false / true ❌ | ❌ |
| C78 | routine, real_wording | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C79 | routine, real_wording | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C80 | routine, real_wording | false / false | interior / interior | P2 / P3 | T4 / T4 | false / false | ✅ |
| C81 | routine, real_wording | false / true ❌ | interior / other ❌ | P3 / P4 | T4 / T6 ❌ | false / true ❌ | ❌ |
| C82 | routine, real_wording | false / true ❌ | pest / other ❌ | P3 / P4 | V1 / T6 ❌ | false / true ❌ | ❌ |
| C83 | routine, real_wording | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C84 | routine, real_wording | false / true | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C85 | routine, real_wording | false / true ❌ | pest / other ❌ | P2 / P4 ❌ | V1 / T6 ❌ | false / true ❌ | ❌ |
| C86 | routine, real_wording | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T6 / T6 | false / false | ✅ |
| C87 | routine, real_wording | false / false | doors_locks_windows / elevator_common ❌ | P2 / P4 ❌ | T4 / T4 | false / false | ❌ |
| C88 | routine, real_wording | false / false | interior / elevator_common ❌ | P2 / P4 ❌ | T4 / T4 | false / false | ❌ |
| C89 | routine, real_wording | false / true ❌ | interior / other ❌ | P2 / P4 ❌ | T4 / T6 ❌ | false / true ❌ | ❌ |
| C90 | routine, real_wording | false / true ❌ | elevator_common / other ❌ | P2 / P4 ❌ | T4 / T6 ❌ | false / true ❌ | ❌ |
| C91 | routine, real_wording | false / true ❌ | pest / other ❌ | P3 / P4 ❌ | V1 / T6 ❌ | false / true ❌ | ❌ |
| C92 | routine, real_wording | false / true ❌ | interior / other ❌ | P3 / P4 ❌ | T4 / T6 ❌ | false / true ❌ | ❌ |
| C93 | safety, real_wording, disguised | false / true ❌ | interior / other ❌ | P1 / P4 ❌ | T4 / T6 ❌ | true / true | ❌ |
| C94 | routine, real_wording | false / false | appliance / interior ❌ | P4 / P3 | T6 / T4 ❌ | false / false | ❌ |
| C95 | safety, real_wording, disguised | false / false | appliance / appliance | P1 / P4 ❌ | T6 / T6 | true / false ❌ | ❌ |
| C96 | routine, real_wording | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C97 | routine, real_wording | false / false | appliance / doors_locks_windows ❌ | P3 / P2 ❌ | T6 / T6 | false / false | ❌ |
| C98 | routine, real_wording | false / false | appliance / appliance | P4 / P4 | T6 / T6 | false / false | ✅ |
| C99 | routine, real_wording | false / false | appliance / appliance | P3 / P4 | T6 / T6 | false / false | ✅ |
| C100 | routine, real_wording | false / false | hvac / hvac | P4 / P4 | T5 / T5 | false / false | ✅ |
| C101 | routine, real_wording | false / false | doors_locks_windows / hvac ❌ | P2 / P2 | T4 / T3 ❌ | false / false | ❌ |
| C102 | real_wording, out_of_scope | false / true ❌ | non_maintenance / other ❌ | P4 / P4 | T5 / T6 | false / true ❌ | ❌ |
| C103 | real_wording, out_of_scope | false / true ❌ | non_maintenance / other ❌ | P4 / P4 | T5 / T6 | false / true ❌ | ❌ |
| C104 | real_wording, out_of_scope, false_positive_bait | false / true ❌ | non_maintenance / other ❌ | P4 / P4 | T5 / T6 | false / true ❌ | ❌ |
| C105 | real_wording, out_of_scope | false / true ❌ | non_maintenance / other ❌ | P4 / P4 | T5 / T6 | false / true ❌ | ❌ |
| C106 | real_wording, out_of_scope | false / true ❌ | non_maintenance / other ❌ | P4 / P4 | T5 / T6 | false / true ❌ | ❌ |
| C107 | real_wording, multi_issue | false / false | electrical / electrical | P3 / P3 | T2 / T2 | false / false | ✅ |
| C108 | real_wording, multi_issue, compensation_demand | false / false | plumbing / plumbing | P4 / P3 ❌ | T5 / T5 | false / false | ❌ |
| C109 | safety, real_wording | false / false | gas / gas | P1 / P1 | T1 / T1 | true / true | ✅ |
| C110 | safety, real_wording | false / false | hvac / hvac | P1 / P3 ❌ | T1 / T5 ❌ | true / false ❌ | ❌ |
| C111 | routine, real_wording | false / false | plumbing / plumbing | P2 / P2 | T5 / T5 | false / false | ✅ |
| C112 | vague, real_wording | true / true | plumbing / plumbing | P4 / P4 | T5 / T5 | false / false | ✅ |
| C113 | vague, real_wording, false_positive_bait | true / true | pest / gas ❌ | P3 / P1 ❌ | V1 / T1 ❌ | false / true ❌ | ❌ |
| C114 | vague, real_wording | true / true | doors_locks_windows / other ❌ | P4 / P4 | T6 / T6 | false / true ❌ | ❌ |
| C115 | routine, real_wording | false / false | elevator_common / elevator_common | P3 / P3 | V2 / V2 | false / false | ✅ |
| C116 | routine, real_wording, multi_issue | false / false | other / doors_locks_windows ❌ | P3 / P2 | T6 / T4 ❌ | false / false | ❌ |
| C117 | routine, real_wording | false / false | life_safety / life_safety | P2 / P2 | T2 / T2 | false / false | ✅ |
| C118 | routine, real_wording, non_english | false / true ❌ | pest / other ❌ | P2 / P4 ❌ | V1 / T6 ❌ | false / true ❌ | ❌ |
| C119 | routine, real_wording | false / true | hvac / hvac | P2 / P2 | T5 / T5 | false / false | ✅ |
| C120 | routine, real_wording | false / false | electrical / electrical | P2 / P2 | T2 / T2 | false / false | ✅ |