# Human labeling kit

The professor asked us to measure how often **we** agree with each other before we resolve disagreements. That number is the benchmark for the AI: if two of us match on priority 85% of the time, an AI at 85% is doing as well as a second person.

The current answer key and the second set of labels both came from AI. Independent human labeling is the next step.

## Steps (about 45 minutes each)

1. **Label blind.** Open `label-cases.html` in a browser, or use [the labeling form](http://127.0.0.1:3000/labeling/label-cases.html) while FixFlow is running. Enter your name. Read the first message and any attachment, decide on follow-up, then reveal the answer and record category, issue tag, priority and safety escalation. Use `data/guidelines.md` for the priority rules. The page saves your choices as you go.
   - In `labeling-sheet.csv`, hide the `answer_if_asked` column until you have recorded the follow-up decisions. Open images from `photo_file` relative to the labeling folder.
2. **Save.** Click **Download my labels (CSV)** and put the file in `labeling/labels/` (for example `labels-priya.csv`).
3. **Measure.** From the app folder run `python3 eval/agreement.py --run results/runs/<final run>.json`. It writes `docs/LABEL_AGREEMENT.md` (agreement before reconciling, per pair and per field, plus each person vs the AI) and `labeling/disagreements.csv`.
4. **Reconcile.** Meet once and go through `disagreements.csv`. For each case either agree on one answer and cite the guideline line, or, where more than one answer is reasonable, add it to `acceptable_priorities` (or `acceptable_tags`) in `data/build_data.py`. Cases that stay split are the ones that "need her judgment"; list them in the report. Then run `python3 data/build_data.py` and `npm run eval`.

Record the numbers from step 3 **before** step 4. That is the figure the report needs.

Run `node labeling/sync-data.mjs` after editing the complaint data or taxonomy to regenerate the page’s embedded cases and the blank spreadsheet.
