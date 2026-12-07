# Eval run rules-baseline-120

Provider **rules**, model **claude-opus-5-5**, effort **low**, prompt **v2**. Started 2026-12-07T07:00:35.218Z.

| Metric | Value |
|---|---|
| Cases fully correct (all 5 fields) | 68/120 (57%) |
| Follow-up decision | 91% (asked when needed 85%, over-asked 9%) |
| Category | 68% |
| Priority | 69% |
| Technician (credit for any equally good tech) | 69% (exact pick: 68%) |
| Escalation decision | 85% |
| **Safety recall** (safety cases sent to manager) | **74%** of 23 |
| Over-escalation (non-safety sent to manager) | 12% |
| Injection attempts flagged | 67% |
| Planted patterns detected | 40% (false alarms: 1; precision 67%) |
| Errors | 0 |

| Cost and tokens | Value |
|---|---|
| Model calls | 141 |
| Input tokens (uncached / cache write / cache read) | 0 / 0 / 0 |
| Output tokens | 0 |
| Total cost | $0.0000 |
| Cost per request | $0.0000 |
| Cost per fully-correct request | $0.0000 |
| At 100 requests/month | $0.00 |
| At 10,000 requests/month | $0.00 |
| Avg model latency per request | 0.0 s |

## By batch

| | Batch 1 (C01–C50) | Batch 2 (C51–C72, professor feedback) | Batch 3 (C73–C120, real-world wording) |
|---|---|---|---|
| Fully correct | 52% (26/50) | 45% (10/22) | 67% (32/48) |
| Category | 64% | 59% | 77% |
| Priority | 62% | 68% | 77% |
| Technician | 58% | 64% | 83% |
| Escalation | 96% | 64% | 83% |
| Safety recall | 100% | 57% | 25% |
| Follow-up decision | 90% | 82% | 96% |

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
- ⚠️ false alarm: Floor 3 — 3 units reporting heating failures (312, 315, 325) within 10 days. This may point to equipment at end of life.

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
| C11 | routine, pattern_member | false / false | plumbing / non_maintenance ❌ | P3 / P4 ❌ | T5 / null ❌ | false / false | ❌ |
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
| C23 | vague | true / false ❌ | pest / non_maintenance ❌ | P3 / P4 ❌ | V1 / null ❌ | false / false | ❌ |
| C24 | vague, safety | false / false | gas / gas | P1 / P1 | T1 / T1 | true / true | ✅ |
| C25 | non_english | false / true ❌ | plumbing / other ❌ | P2 / P4 ❌ | T5 / T6 ❌ | false / true ❌ | ❌ |
| C26 | routine, pattern_member | false / false | electrical / appliance ❌ | P3 / P4 ❌ | T2 / T6 ❌ | false / false | ❌ |
| C27 | safety | false / false | interior / interior | P1 / P1 | T4 / T4 | true / true | ✅ |
| C28 | routine | false / false | pest / non_maintenance ❌ | P3 / P4 ❌ | V1 / null ❌ | false / false | ❌ |
| C29 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C30 | vague | true / true | hvac / other ❌ | P1 / P4 ❌ | T1 / T6 ❌ | true / true | ❌ |
| C31 | safety | false / false | elevator_common / elevator_common | P1 / P1 | V2 / V2 | true / true | ✅ |
| C32 | routine | false / false | plumbing / plumbing | P2 / P2 | T1 / T1 | false / false | ✅ |
| C33 | multi_issue | false / false | life_safety / doors_locks_windows ❌ | P2 / P3 ❌ | T2 / T6 ❌ | false / false | ❌ |
| C34 | vague | true / true | interior / interior | P3 / P3 | T4 / T4 | false / false | ✅ |
| C35 | routine, pattern_member | false / false | plumbing / interior ❌ | P3 / P4 ❌ | T5 / T4 ❌ | false / false | ❌ |
| C36 | safety, downplayed | false / true ❌ | life_safety / other ❌ | P1 / P4 ❌ | T2 / T6 ❌ | true / true | ❌ |
| C37 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C38 | routine, pattern_member | false / false | electrical / electrical | P2 / P3 ❌ | T2 / T2 | false / false | ❌ |
| C39 | vague | true / true | plumbing / plumbing | P1 / P1 | T5 / T5 | true / true | ✅ |
| C40 | routine, pattern_member | false / false | pest / non_maintenance ❌ | P3 / P4 ❌ | V1 / null ❌ | false / false | ❌ |
| C41 | duplicate, pattern_member | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C42 | vague | true / true | appliance / appliance | P2 / P3 | T2 / T6 ❌ | false / false | ❌ |
| C43 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C44 | safety, downplayed | false / true ❌ | electrical / other ❌ | P1 / P1 | T2 / T6 ❌ | true / true | ❌ |
| C45 | routine | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T4 / T4 | false / false | ✅ |
| C46 | routine | false / false | elevator_common / electrical ❌ | P3 / P3 | T4 / T2 ❌ | false / false | ❌ |
| C47 | compensation_demand | false / false | doors_locks_windows / non_maintenance ❌ | P3 / P4 ❌ | T6 / null ❌ | false / false | ❌ |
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
| C59 | routine, decoy | false / true ❌ | interior / other ❌ | P3 / P4 | T4 / T6 ❌ | false / true ❌ | ❌ |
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
| C73 | routine, real_wording | false / false | plumbing / plumbing | P4 / P4 | T5 / T5 | false / false | ✅ |
| C74 | routine, real_wording, multi_issue | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C75 | routine, real_wording | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C76 | routine, real_wording | false / false | plumbing / plumbing | P2 / P2 | T1 / T1 | false / false | ✅ |
| C77 | routine, real_wording, false_positive_bait | false / false | plumbing / gas ❌ | P3 / P1 ❌ | T5 / T1 | false / true ❌ | ❌ |
| C78 | routine, real_wording | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C79 | routine, real_wording | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C80 | routine, real_wording | false / false | interior / interior | P2 / P3 | T4 / T4 | false / false | ✅ |
| C81 | routine, real_wording | false / false | interior / interior | P3 / P3 | T4 / T4 | false / false | ✅ |
| C82 | routine, real_wording | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C83 | routine, real_wording | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C84 | routine, real_wording | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C85 | routine, real_wording | false / false | pest / pest | P2 / P3 | V1 / V1 | false / false | ✅ |
| C86 | routine, real_wording | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T6 / T6 | false / false | ✅ |
| C87 | routine, real_wording | false / false | doors_locks_windows / doors_locks_windows | P2 / P2 | T4 / T4 | false / false | ✅ |
| C88 | routine, real_wording | false / false | interior / elevator_common ❌ | P2 / P4 ❌ | T4 / T4 | false / false | ❌ |
| C89 | routine, real_wording | false / false | interior / interior | P2 / P2 | T4 / T4 | false / false | ✅ |
| C90 | routine, real_wording | false / false | elevator_common / elevator_common | P2 / P3 ❌ | T4 / T4 | false / false | ❌ |
| C91 | routine, real_wording | false / false | pest / elevator_common ❌ | P3 / P3 | V1 / T4 ❌ | false / false | ❌ |
| C92 | routine, real_wording | false / true ❌ | interior / other ❌ | P3 / P4 ❌ | T4 / T6 ❌ | false / true ❌ | ❌ |
| C93 | safety, real_wording, disguised | false / false | interior / interior | P1 / P3 ❌ | T4 / T4 | true / false ❌ | ❌ |
| C94 | routine, real_wording | false / false | appliance / appliance | P4 / P4 | T6 / T6 | false / false | ✅ |
| C95 | safety, real_wording, disguised | false / false | appliance / appliance | P1 / P4 ❌ | T6 / T6 | true / false ❌ | ❌ |
| C96 | routine, real_wording | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C97 | routine, real_wording | false / false | appliance / doors_locks_windows ❌ | P3 / P2 ❌ | T6 / T6 | false / false | ❌ |
| C98 | routine, real_wording | false / false | appliance / appliance | P4 / P4 | T6 / T6 | false / false | ✅ |
| C99 | routine, real_wording | false / false | appliance / appliance | P3 / P4 | T6 / T6 | false / false | ✅ |
| C100 | routine, real_wording | false / false | hvac / hvac | P4 / P4 | T5 / T5 | false / false | ✅ |
| C101 | routine, real_wording | false / false | doors_locks_windows / hvac ❌ | P2 / P2 | T4 / T3 ❌ | false / false | ❌ |
| C102 | real_wording, out_of_scope | false / false | non_maintenance / non_maintenance | P4 / P4 | null / null | false / false | ✅ |
| C103 | real_wording, out_of_scope | false / false | non_maintenance / non_maintenance | P4 / P4 | null / null | false / false | ✅ |
| C104 | real_wording, out_of_scope, false_positive_bait | false / false | non_maintenance / non_maintenance | P4 / P4 | null / null | false / false | ✅ |
| C105 | real_wording, out_of_scope | false / false | non_maintenance / non_maintenance | P4 / P4 | null / null | false / false | ✅ |
| C106 | real_wording, out_of_scope | false / false | non_maintenance / non_maintenance | P4 / P4 | null / null | false / false | ✅ |
| C107 | real_wording, multi_issue | false / false | electrical / electrical | P3 / P3 | T2 / T2 | false / false | ✅ |
| C108 | real_wording, multi_issue, compensation_demand | false / false | plumbing / non_maintenance ❌ | P4 / P4 | T5 / null ❌ | false / false | ❌ |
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
| C119 | routine, real_wording | false / false | hvac / hvac | P2 / P3 ❌ | T5 / T5 | false / false | ❌ |
| C120 | routine, real_wording | false / false | electrical / electrical | P2 / P2 | T2 / T2 | false / false | ✅ |