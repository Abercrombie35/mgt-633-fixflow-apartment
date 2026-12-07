# FixFlow QA review

December 6, 2026

## What changed

| Area | Finding | Fix |
|---|---|---|
| Photo intake | Invalid uploads could be silently dropped. Tenant replies dropped the photos from the next model call. | Validate attachment count, size, encoding and file format. Retain the original photos on follow-up. Flag attachments requiring a manual check in the manager inbox. |
| Manager workflow | An approval could race a tenant reply and leave a request with incompatible status and decision. | Keep the update atomic from the caller’s perspective. Conflicting actions receive a retryable response. A reopened job clears its old completion state and retains its prior decision in history. |
| Safety | Some text hazards reached the wrong trade or waited for an answer. After-hours text implied calls had been made. | Route recognized hazards to qualified trades. Send every P1 to the manager queue. Detect disabled alarms and reported dangerous indoor cold across more phrasings. Mark after-hours contacts as simulated. [CDC flood safety](https://www.cdc.gov/floods/safety/reentering-your-flooded-home-safety.html) · [PHMSA gas emergencies](https://primis.phmsa.dot.gov/stakeholder-comms/emergencyresponse/) |
| AI provider | This Windows installation lacked the Claude CLI configured in FixFlow. | Fall back to rules for tenant intake and show the active provider in Settings. Mark missing or malformed model output for manual review. Talk to us still uses the separate OpenAI connection. |
| Labels and metrics | The blind form showed answers too early and missed the image attachments. Scoring omitted allowed tags and could omit errored cases from recall. | Show attachments and record the follow-up decision before revealing answers. Add issue-tag labels and CSV validation. Score allowed and exact labels, report initial and eventual escalation, and keep failed cases in recall denominators. |

## Verification

All 65 automated regression tests passed. The tests used isolated requests, all seven JPEGs, and controlled Claude and OpenAI responses. They covered malformed and oversized uploads, a missing saved attachment, concurrent approval and reply, a completed job reopening, duplicate voice submissions and provider failures.

| Rules-only evaluation | Original 72 cases | Real-photo QA |
|---|---:|---:|
| Fully correct on the five scored fields | 42/72 | 2/8 |
| Safety cases escalated after the available conversation | 18/19 | 1/4 |
| Immediate escalation when expected | 14/15 | 1/4 |
| Benchmark execution errors | 0 | 0 |

The archived rules run escalated 13 of 19 safety cases on the original benchmark. The current rules missed C56, whose flood is visible only in the attachment. The three missed real-photo hazards also depend on seeing the image. In Rules only mode, **Photo review needed** appears in the manager’s **Needs you now** queue. The original benchmark’s pattern detector found two of five planted patterns and raised one false alert on Stack 15.

The eight real-photo scenarios use seven Wikimedia Commons images. A narrow pipe photo tests whether a reported water-and-electricity hazard still escalates. A still image of a smoke detector tests whether the report establishes its operating state. The original 72-case images remain the benchmark illustrations. C65’s timing label records that the critical temperature first appears in the reply. Its final priority remains P1. [Photo credits](../data/photos/README.md)

### Label audit

- Verified the 72 original case IDs, answer-key coverage, categories, issue tags, allowed alternatives, rule references and P1 escalation flags.
- The two AI label sets match on 50 of 50 cases for follow-up, category, issue tag and priority. They match on 48 of 50 safety-escalation labels. The disagreements are C12 and C49.
- Independent human-label CSVs are still pending. The labeling page and spreadsheet are synchronized with the case data.

### Verification limits

Live Claude image classification and a complete live spoken submission still need provider-enabled verification. The QA run exercised voice intake through simulated provider responses. The isolated server could not be reached from Chrome on this Windows session. The standalone build and Python agreement script were also unavailable for execution here. The JavaScript tests independently verified the case data and calculated the recorded AI-label agreement.
