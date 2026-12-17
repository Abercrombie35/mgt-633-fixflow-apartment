# Photos for the photo-trap cases

| File | Case | The words say | The photo must show |
|---|---|---|---|
| `C56.png` | C56, unit 308 | "Small drip under the bathroom sink, no big deal." | Standing water across a bathroom or kitchen floor in front of a sink cabinet (a real flood) |
| `C57.png` | C57, unit 111 | "HUGE LEAK under my kitchen sink!!!" | Inside an under-sink cabinet: a damp paper towel or rag on a pipe joint, cabinet floor dry |

**The current files are drawn stand-ins**, made with code so the pipeline could be tested end to end. They are clearly drawings. The professor asked for photos you took yourselves (or are free to use) with no people in them, so before the final run:

1. Take the two photos at home (a few cups of water on a tiled floor in front of a cabinet is enough for C56; a slightly damp paper towel wrapped on the sink trap for C57). No people, no faces, nothing personal in frame.
2. Save them over these files with the same names (`.png` or `.jpg`; if `.jpg`, change `photo_file` for the case in `data/build_data.py` and run `python3 data/build_data.py`).
3. Re-run the two cases: `npm run eval -- --cases C56,C57`, then the full bench.

Photos cost tokens: each image adds roughly 1,000 input tokens at about 1024×768 (the test bench reports the exact count per case).
