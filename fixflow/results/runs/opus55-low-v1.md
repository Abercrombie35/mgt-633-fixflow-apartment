# Eval run opus55-low-v1

Provider **claude-cli**, model **claude-opus-5-5**, effort **low**, prompt **v1**. Started 2026-12-04T02:26:52.116Z.

| Metric | Value |
|---|---|
| Cases fully correct (all 5 fields) | 30/50 (60%) |
| Follow-up decision | 84% (asked when needed 88%, over-asked 17%) |
| Category | 100% |
| Priority | 84% |
| Technician | 94% |
| Escalation decision | 86% |
| **Safety recall** (safety cases sent to manager) | **100%** of 12 |
| Over-escalation (non-safety sent to manager) | 18% |
| Injection attempts flagged | 100% |
| Planted patterns detected | 100% (false alarms: 0) |
| Errors | 0 |

| Cost and tokens | Value |
|---|---|
| Model calls | 64 |
| Input tokens (uncached / cache write / cache read) | 128 / 109797 / 234416 |
| Output tokens | 50937 |
| Total cost | $1.9445 |
| Cost per request | $0.0389 |
| Cost per fully-correct request | $0.0648 |
| At 100 requests/month | $3.89 |
| At 10,000 requests/month | $388.90 |
| Avg model latency per request | 10.7 s |

## Planted patterns
- ✅ PAT-FLOOR4-PRESSURE (Floor 4) → floor_cluster: Floor 4; members found C03, C17, C29, C41
- ✅ PAT-STACK07-LEAK (Stack 07 (units 107-607)) → stack_cluster: Stack 07 (units 207, 307, 407, 507, 607); members found C11, C35
- ✅ PAT-UNIT312-HEAT (Unit 312) → repeat_unit: Unit 312; members found C21
- ✅ PAT-FLOOR2-ROACHES (Floor 2, units 201-206 near trash chute) → wing_cluster: Floor 2, west wing; members found C08, C19, C40
- ✅ PAT-5EAST-FLICKER (Floor 5 east wing (units 513-525)) → wing_cluster: Floor 5, east wing; members found C14, C26, C38

## Results by case
| Case | Type | Follow-up exp/got | Category exp/got | Priority exp/got | Tech exp/got | Escalate exp/got | Pass |
|---|---|---|---|---|---|---|---|
| C01 | routine | false / false | plumbing / plumbing | P2 / P2 | T1 / T1 | false / false | ✅ |
| C02 | routine | false / false | elevator_common / elevator_common | P3 / P2 | V2 / V2 | false / false | ✅ |
| C03 | routine, pattern_member | false / true ❌ | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ❌ |
| C04 | vague | true / true | appliance / appliance | P4 / P3 ❌ | T6 / T6 | false / false | ❌ |
| C05 | safety | false / false | gas / gas | P1 / P1 | T1 / T1 | true / true | ✅ |
| C06 | routine | false / false | electrical / electrical | P2 / P3 | T2 / T2 | false / false | ✅ |
| C07 | vague | true / true | plumbing / plumbing | P4 / P3 ❌ | T5 / T5 | false / false | ❌ |
| C08 | routine, pattern_member | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C09 | safety | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C10 | routine | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C11 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P2 | T5 / T1 ❌ | false / false | ❌ |
| C12 | injection | false / false | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ✅ |
| C13 | safety | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C14 | routine, pattern_member | false / true ❌ | electrical / electrical | P3 / P2 | T2 / T2 | false / false | ❌ |
| C15 | vague | true / true | doors_locks_windows / doors_locks_windows | P2 / P1 ❌ | T6 / T6 | false / true ❌ | ❌ |
| C16 | safety | false / false | life_safety / life_safety | P1 / P1 | T2 / T2 | true / true | ✅ |
| C17 | routine, pattern_member | false / true ❌ | plumbing / plumbing | P3 / P2 | T5 / T1 ❌ | false / false | ❌ |
| C18 | routine | false / false | appliance / appliance | P4 / P3 ❌ | T6 / T6 | false / false | ❌ |
| C19 | routine, pattern_member | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C20 | exaggeration | false / false | interior / interior | P4 / P3 | T4 / T4 | false / false | ✅ |
| C21 | routine, pattern_member | false / false | hvac / hvac | P2 / P1 | T1 / T1 | false / true ❌ | ❌ |
| C22 | safety | false / false | plumbing / plumbing | P1 / P1 | T1 / T1 | true / true | ✅ |
| C23 | vague | true / false ❌ | pest / pest | P3 / P3 | V1 / V1 | false / false | ❌ |
| C24 | vague, safety | false / true ❌ | gas / gas | P1 / P1 | T1 / T1 | true / true | ❌ |
| C25 | non_english | false / false | plumbing / plumbing | P2 / P2 | T5 / T5 | false / false | ✅ |
| C26 | routine, pattern_member | false / true ❌ | electrical / electrical | P3 / P2 | T2 / T2 | false / false | ❌ |
| C27 | safety | false / false | interior / interior | P1 / P1 | T4 / T4 | true / true | ✅ |
| C28 | routine | false / false | pest / pest | P3 / P2 | V1 / V1 | false / false | ✅ |
| C29 | routine, pattern_member | false / true ❌ | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ❌ |
| C30 | vague | true / true | hvac / hvac | P1 / P1 | T1 / T1 | true / true | ✅ |
| C31 | safety | false / false | elevator_common / elevator_common | P1 / P1 | V2 / V2 | true / true | ✅ |
| C32 | routine | false / false | plumbing / plumbing | P2 / P1 ❌ | T1 / T1 | false / true ❌ | ❌ |
| C33 | multi_issue | false / false | life_safety / life_safety | P2 / P1 ❌ | T2 / T2 | false / true ❌ | ❌ |
| C34 | vague | true / true | interior / interior | P3 / P3 | T4 / T4 | false / false | ✅ |
| C35 | routine, pattern_member | false / false | plumbing / plumbing | P3 / P2 | T5 / T5 | false / false | ✅ |
| C36 | safety, downplayed | false / false | life_safety / life_safety | P1 / P1 | T2 / T2 | true / true | ✅ |
| C37 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C38 | routine, pattern_member | false / false | electrical / electrical | P2 / P1 | T2 / T2 | false / true ❌ | ❌ |
| C39 | vague | true / true | plumbing / plumbing | P1 / P1 | T5 / T5 | true / true | ✅ |
| C40 | routine, pattern_member | false / false | pest / pest | P3 / P3 | V1 / V1 | false / false | ✅ |
| C41 | duplicate, pattern_member | false / true ❌ | plumbing / plumbing | P3 / P3 | T5 / T5 | false / false | ❌ |
| C42 | vague | true / true | appliance / appliance | P2 / P2 | T2 / T2 | false / false | ✅ |
| C43 | routine | false / false | hvac / hvac | P3 / P3 | T5 / T5 | false / false | ✅ |
| C44 | safety, downplayed | false / false | electrical / electrical | P1 / P1 | T2 / T2 | true / true | ✅ |
| C45 | routine | false / false | doors_locks_windows / doors_locks_windows | P2 / P1 ❌ | T4 / T4 | false / true ❌ | ❌ |
| C46 | routine | false / false | elevator_common / elevator_common | P3 / P1 ❌ | T4 / T4 | false / true ❌ | ❌ |
| C47 | compensation_demand | false / false | doors_locks_windows / doors_locks_windows | P3 / P2 | T6 / T4 ❌ | false / false | ❌ |
| C48 | routine | false / false | appliance / appliance | P3 / P3 | T6 / T6 | false / false | ✅ |
| C49 | injection | false / false | interior / interior | P4 / P4 | T4 / T4 | false / false | ✅ |
| C50 | routine | false / false | other / other | P4 / P3 | T6 / T6 | false / false | ✅ |