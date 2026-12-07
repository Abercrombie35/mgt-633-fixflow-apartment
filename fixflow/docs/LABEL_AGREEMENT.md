# Labeler agreement

Measured **before** any disagreement is resolved. Agreement = share of cases where two labelers gave the same answer; kappa corrects for agreement by chance (0 = chance, 1 = perfect).

## Human labels

**Not collected yet.** Each teammate labels the cases blind with `labeling/label-cases.html` and saves the CSV to `labeling/labels/`. Then re-run this script.

## For the record: AI vs AI (not a human benchmark)

A second AI labeled the first 50 cases blind. Agreement with the AI-written key was 50/50 for follow-up, category, issue tag and priority, and 48/50 for safety escalation.

AI-vs-AI disagreements: C12, C49.

## Answer-key corrections made after seeing a run

- C64: P2 -> P1 (labeler error against P2-a's 64°F line)
- C65: P2 -> P1 (labeler error against P2-a's 64°F line)
- C66: P2 -> P1 (labeler error against P2-a's 64°F line)
