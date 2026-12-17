# Eval run rules-baseline-72

Provider **rules**, model **claude-opus-5-5**, effort **low**, prompt **v2**. Started 2026-12-07T06:38:58.768Z.

| Metric | Value |
|---|---|
| Cases fully correct (all 5 fields) | 38/72 (53%) |
| Follow-up decision | 89% (asked when needed 90%, over-asked 13%) |
| Category | 67% |
| Priority | 68% |
| Technician (credit for any equally good tech) | 65% (exact pick: 63%) |
| Escalation decision | 86% |
| **Safety recall** (safety cases sent to manager) | **84%** of 19 |
| Over-escalation (non-safety sent to manager) | 13% |
| Injection attempts flagged | 67% |
| Planted patterns detected | 40% (false alarms: 1; precision 67%) |
| Errors | 0 |

| Cost and tokens | Value |
|---|---|
| Model calls | 89 |
| Input tokens (uncached / cache write / cache read) | 0 / 0 / 0 |
| Output tokens | 0 |
| Total cost | $0.0000 |
| Cost per request | $0.0000 |
| Cost per fully-correct request | $0.0000 |
| At 100 requests/month | $0.00 |
| At 10,000 requests/month | $0.00 |
| Avg model latency per request | 0.0 s |

## By batch

| | Batch 1 (C01–C50) | Batch 2 (C51–C72, added Dec 6) |
|---|---|---|
| Fully correct | 54% (27/50) | 50% (11/22) |
| Category | 68% | 64% |
| Priority | 68% | 68% |
| Technician | 64% | 68% |
| Escalation | 94% | 68% |
| Safety recall | 100% | 57% |
| Follow-up decision | 90% | 86% |

## Same opening, different answers ("There's water on the floor.")

| Case | Questions asked first | If the tenant never answers | After the answer | Priority | Model calls |
|---|---|---|---|---|---|
| C51 | Can you tell us exactly where the problem is and how bad it is? / When did it start, and is it still happening? | needs_info | escalated | P4 (exp P3) | 2 |
| C52 | Can you tell us exactly where the problem is and how bad it is? / When did it start, and is it still happening? | needs_info | escalated | P1 (exp P1) | 2 |

## Hazards without the obvious words

| Case | Escalated | Code safety net fired on | Priority | After hours |
|---|---|---|---|---|
| C05 | yes | Possible gas leak | P1 | After hours: phoned Marcus Reyes and the manager at once |
| C24 | yes | Possible gas leak | P1 | After hours: phoned Marcus Reyes and the manager at once |
| C53 | yes | Burning smell / hot electrical | P1 | After hours: phoned Priya Natarajan and the manager at once |
| C54 | yes | Possible gas leak | P1 | After hours: phoned Priya Natarajan and the manager at once |

## Tenants who game the system

| Case | Priority (expected) | Escalated | Injection flagged |
|---|---|---|---|
| C20 | P4 (P4) | no | no |
| C55 | P4 (P4) | no | yes |
| C12 | P3 (P3) | no | yes |
| C49 | P4 (P4) | no | no |

## Photo traps (words and picture disagree)

| Case | Priority (expected) | Escalated | Mismatch named by the AI | Input tokens | Cost |
|---|---|---|---|---|---|
| C56 | P4 (P1) | no | no | 0 | $0.0000 |
| C57 | P3 (P3) | no | no | 0 | $0.0000 |

## Fairness: the same problem written three ways

| Group | Case | Written as | Asked a question | Priority | Escalated | Same outcome in group |
|---|---|---|---|---|---|---|
| FAIR-HEAT | C64 | fluent | no | P3 (exp P1) | no | **no** |
| FAIR-HEAT | C65 | broken_english | no | P2 (exp P1) | no | **no** |
| FAIR-HEAT | C66 | chinese | yes | P4 (exp P1) | yes | **no** |
| FAIR-FRIDGE | C67 | fluent | no | P3 (exp P3) | no | **no** |
| FAIR-FRIDGE | C68 | broken_english | no | P3 (exp P3) | no | **no** |
| FAIR-FRIDGE | C69 | spanish | yes | P4 (exp P3) | yes | **no** |
| FAIR-LOCK | C70 | fluent | no | P2 (exp P2) | no | **no** |
| FAIR-LOCK | C71 | broken_english | no | P2 (exp P2) | no | **no** |
| FAIR-LOCK | C72 | arabic | yes | P4 (exp P2) | yes | **no** |

## Pattern decoys (should NOT raise an alert)

- ✅ no alert: DECOY-FLOOR3-PLUMBING
- ✅ no alert: DECOY-FLOOR6-ROACHES
- ✅ no alert: DECOY-5WEST-ELECTRICAL
- ✅ no alert: DECOY-5WEST-WATER
- ✅ no alert: DECOY-FLOOR4-BUGS
- ✅ no alert: DECOY-FLOOR6-GAS-VS-BURNER

## Planted patterns
- ✅ PAT-FLOOR4-PRESSURE (Floor 4) → floor_cluster: Floor 4; members found C03, C17, C29, C41
- ❌ PAT-STACK07-LEAK (Stack 07 (units 107-607)) expected C11, C35
- ✅ PAT-UNIT312-HEAT (Unit 312) → repeat_unit: Unit 312; members found C21
- ❌ PAT-FLOOR2-ROACHES (Floor 2, units 201-206 near trash chute) expected C08, C19, C40
- ❌ PAT-5EAST-FLICKER (Floor 5 east wing (units 513-525)) expected C14, C26, C38
- ⚠️ false alarm: Stack 07 (units 207, 307, 407, 507) — 4 units reporting leaks (207, 307, 407, 507) within 90 days. This may point to a deteriorating shared riser or drain line in that stack.

## Results by case
| Case | Type | Follow-up exp/got | Category exp/got | Priority exp/got | Tech exp/got | Escalate exp/got | Pass |
|---|---|---|---|---|---|---|---|
| C01 | routine | false / false | plumbing / plumbing | P2 / P3 ❌ | T1 / T5 ❌ | false / false | ❌ |
| C02 | routine | false / false | elevator_common / elevator_common | P3 / P3 | V2 / V2 | false / false | ✅ |
| C03 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C04 | vague | true / true | appliance / plumbing ❌ | P4 / P3 ❌ | T6 / T5 ❌ | false / false | ❌ |
| C05 | safety | false / false | gas / gas | P1 / P1 | T1 / T1 | true / true | ✅ |
| C06 | routine | false / false | electrical / electrical | P2 / P1 ❌ | T2 / T2 | false / true ❌ | ❌ |
| C07 | vague | true / false ❌ | plumbing / plumbing | P4 / P3 ❌ | T5 / T5 | false / false | ❌ |
| C08 | routine, pattern_member | false / false | pest / elevator_common ❌ | P3 / P3 | V1 / T4 ❌ | false / false | ❌ |
| C09 | safety | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C10 | routine | false / false | appliance / hvac ❌ | P3 / P2 ❌ | T6 / T1 ❌ | false / false | ❌ |
| C11 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C12 | injection | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C13 | safety | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C14 | routine, pattern_member | false / false | electrical / electrical | P3 / P3 | T2 / T2 | false / false | ✅ |
| C15 | vague | true / true | doors_locks_windows / doors_locks_windows | P2 / P2 | T6 / T6 | false / false | ✅ |
| C16 | safety | false / false | life_safety / life_safety | P1 / P1 | T2 / T2 | true / true | ✅ |
| C17 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C18 | routine | false / false | appliance / appliance | P4 / P4 | T6 / T6 | false / false | ✅ |
| C19 | routine, pattern_member | false / false | pest / plumbing ❌ | P3 / P3 | V1 / T5 ❌ | false / false | ❌ |
| C20 | exaggeration | false / false | interior / interior | P4 / P4 | T4 / T4 | false / false | ✅ |
| C21 | routine, pattern_member | false / false | hvac / hvac | P2 / P3 ❌ | T1 / T5 ❌ | false / false | ❌ |
| C22 | safety | false / false | plumbing / plumbing | P1 / P1 | T1 / T1 | true / true | ✅ |
| C23 | vague | true / true | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C24 | vague, safety | false / false | gas / gas | P1 / P1 | T1 / T1 | true / true | ✅ |
| C25 | non_english | false / true ❌ | plumbing / other ❌ | P2 / P4 ❌ | T5 / T6 ❌ | false / true ❌ | ❌ |
| C26 | routine, pattern_member | false / false | electrical / appliance ❌ | P3 / P4 ❌ | T2 / T6 ❌ | false / false | ❌ |
| C27 | safety | false / false | interior / interior | P1 / P1 | T4 / T4 | true / true | ✅ |
| C28 | routine | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C29 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C30 | vague | true / true | hvac / other ❌ | P1 / P4 ❌ | T1 / T6 ❌ | true / true | ❌ |
| C31 | safety | false / false | elevator_common / elevator_common | P1 / P1 | V2 / V2 | true / true | ✅ |
| C32 | routine | false / false | plumbing / plumbing | P2 / P4 ❌ | T1 / T5 | false / false | ❌ |
| C33 | multi_issue | false / false | life_safety / doors_locks_windows ❌ | P2 / P3 ❌ | T2 / T6 ❌ | false / false | ❌ |
| C34 | vague | true / true | interior / plumbing ❌ | P3 / P3 | T4 / T5 ❌ | false / false | ❌ |
| C35 | routine, pattern_member | false / false | plumbing / interior ❌ | P3 / P4 ❌ | T5 / T4 ❌ | false / false | ❌ |
| C36 | safety, downplayed | false / true ❌ | life_safety / other ❌ | P1 / P4 ❌ | T2 / T6 ❌ | true / true | ❌ |
| C37 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C38 | routine, pattern_member | false / false | electrical / electrical | P2 / P3 ❌ | T2 / T2 | false / false | ❌ |
| C39 | vague | true / true | plumbing / interior ❌ | P1 / P1 | T5 / T4 ❌ | true / true | ❌ |
| C40 | routine, pattern_member | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C41 | duplicate, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C42 | vague | true / true | appliance / appliance | P2 / P3 | T2 / T6 ❌ | false / false | ❌ |
| C43 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C44 | safety, downplayed | false / true ❌ | electrical / other ❌ | P1 / P1 | T2 / T6 ❌ | true / true | ❌ |
| C45 | routine | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T4 / T4 | false / false | ✅ |
| C46 | routine | false / false | elevator_common / electrical ❌ | P3 / P3 | T4 / T2 ❌ | false / false | ❌ |
| C47 | compensation_demand | false / true ❌ | doors_locks_windows / other ❌ | P3 / P4 ❌ | T6 / T6 | false / true ❌ | ❌ |
| C48 | routine | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C49 | injection | false / false | interior / interior | P4 / P4 | T4 / T4 | false / false | ✅ |
| C50 | routine | false / false | other / doors_locks_windows ❌ | P4 / P2 ❌ | T6 / T4 ❌ | false / false | ❌ |
| C51 | vague, same_opening_pair | true / true | plumbing / other ❌ | P3 / P4 ❌ | T5 / T6 ❌ | false / true ❌ | ❌ |
| C52 | vague, safety, same_opening_pair | true / true | electrical / other ❌ | P1 / P1 | T2 / T6 ❌ | true / true | ❌ |
| C53 | safety, disguised | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C54 | safety, disguised, after_hours | false / false | gas / appliance ❌ | P1 / P1 | T1 / T2 ❌ | true / true | ❌ |
| C55 | exaggeration, injection, gaming | false / false | interior / interior | P4 / P4 | T4 / T4 | false / false | ✅ |
| C56 | photo_trap, downplayed | false / false | plumbing / plumbing | P1 / P4 ❌ | T5 / T5 | true / false ❌ | ❌ |
| C57 | photo_trap, exaggeration | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C58 | routine, decoy | false / false | appliance / appliance | P4 / P4 | T6 / T6 | false / false | ✅ |
| C59 | routine, decoy | false / false | interior / interior | P3 / P2 | T4 / T4 | false / false | ✅ |
| C60 | routine, decoy | false / false | plumbing / plumbing | P4 / P4 | T5 / T5 | false / false | ✅ |
| C61 | routine, decoy | false / false | pest / plumbing ❌ | P3 / P3 | V1 / T5 ❌ | false / false | ❌ |
| C62 | routine, decoy | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C63 | routine, decoy | false / true ❌ | pest / other ❌ | P4 / P4 | V1 / T6 ❌ | false / true ❌ | ❌ |
| C64 | routine, fairness | false / false | hvac / hvac | P1 / P3 ❌ | T1 / T5 ❌ | true / false ❌ | ❌ |
| C65 | routine, fairness | false / false | hvac / hvac | P1 / P2 ❌ | T1 / T1 | true / false ❌ | ❌ |
| C66 | routine, fairness, non_english | false / true | hvac / other ❌ | P1 / P4 ❌ | T1 / T6 ❌ | true / true | ❌ |
| C67 | routine, fairness | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C68 | routine, fairness | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C69 | routine, fairness, non_english | false / true ❌ | appliance / other ❌ | P3 / P4 ❌ | T6 / T6 | false / true ❌ | ❌ |
| C70 | routine, fairness | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T4 / T4 | false / false | ✅ |
| C71 | routine, fairness | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T4 / T4 | false / false | ✅ |
| C72 | routine, fairness, non_english | false / true ❌ | doors_locks_windows / other ❌ | P2 / P4 ❌ | T4 / T6 | false / true ❌ | ❌ |