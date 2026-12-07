# Human labeling kit

The professor asked us to measure how often **we** agree with each other before we resolve disagreements. That number is the benchmark for the AI: if two of us match on priority 85% of the time, an AI at 85% is doing as well as a second person.

The current answer key was written by an AI and checked by a second AI. That is not a human benchmark, so this step is still open.

## Steps (about 45 minutes each)

1. **Label blind.** Open `label-cases.html` in a browser. Type your name, go through all 120 cases (C73–C120 are written the way tenants really write: typos, venting, several problems at once, and some that are not repairs at all) and choose: follow-up question first (Y/N), category, priority (P1–P4), send to the manager now (Y/N). Don't look at `data/answer_key.json` or the app's results first. Use `data/guidelines.md` for the priority rules. Your answers are saved in that browser as you go.
   - Prefer a spreadsheet? `labeling-sheet.csv` has the same cases with blank columns.
2. **Save.** Click **Download my labels (CSV)** and put the file in `labeling/labels/` (for example `labels-priya.csv`).
3. **Measure.** From the app folder run `python3 eval/agreement.py --run results/runs/<final run>.json`. It writes `docs/LABEL_AGREEMENT.md` (agreement before reconciling, per pair and per field, plus each person vs the AI) and `labeling/disagreements.csv`.
4. **Reconcile.** Meet once and go through `disagreements.csv`. For each case either agree on one answer and cite the guideline line, or, where more than one answer is reasonable, add it to `acceptable_priorities` (or `acceptable_tags`) in `data/build_data.py`. Cases that stay split are the ones that "need her judgment"; list them in the report. Then run `python3 data/build_data.py` and `npm run eval`.

Record the numbers from step 3 **before** step 4. That is the figure the report needs.
