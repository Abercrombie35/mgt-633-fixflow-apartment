// Builds the single-page online demo (dist-web/index.html + dist-web/data.json).
// node web/build.mjs   (needs esbuild: npm i -D esbuild)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { loadData, SIM } from '../src/data.js';
import { listRuns, getRun, getRunRaw } from '../src/eval.js';
import { replayAfterHours } from '../src/afterhours.js';
import { replayWorkOrderHistory } from '../src/history.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || path.join(ROOT, 'dist-web');
fs.mkdirSync(OUT, { recursive: true });
const d = loadData(true);

// Recorded inbox = the final eval run's triage of the 120 complaints (what "Load this week" does on the server).
const FINAL = 'opus55-v4-120-final';
const raw = getRunRaw(FINAL);
let seq = 1000;
const week = d.complaints.map((c) => {
  const cached = raw.results.find((r) => r.id === c.id).request;
  seq += 1;
  const id = `R-${seq}`;
  // Recorded before two later code changes: reword the after-hours sentence, and list past repairs in the work order.
  const r = replayWorkOrderHistory(replayAfterHours({ ...cached, id, source_case_id: c.id, demo_from_run: FINAL }));
  if (c.photo_file) {
    const pf = path.join(ROOT, 'data', c.photo_file);
    if (fs.existsSync(pf)) r.photos = [`data:image/${path.extname(pf).slice(1).replace('jpg', 'jpeg')};base64,${fs.readFileSync(pf).toString('base64')}`];
  }
  if (r.work_order) r.work_order = { ...r.work_order, number: `WO-26-${seq}` };
  return r;
}).sort((a, b) => (a.submitted_at < b.submitted_at ? 1 : -1));

const runs = listRuns().filter((r) => r.status === 'done');
const runDetails = {};
for (const r of runs) {
  const full = getRun(r.run_id);
  delete full.results;
  for (const c of full.cases) delete c.text;
  runDetails[r.run_id] = full;
}

const data = {
  'taxonomy.json': d.taxonomy, 'units.json': d.units, 'technicians.json': d.technicians, 'repair_history.json': d.history,
  'complaints.json': [], 'answer_key.json': [], 'patterns.json': { patterns: d.patterns, decoys: d.decoys }, 'guidelines.md': d.guidelines,
  week, runs, runDetails, sim: SIM,
};
fs.writeFileSync(path.join(OUT, 'data.json'), JSON.stringify(data));

const shim = await build({
  entryPoints: [path.join(ROOT, 'web/entry.js')], bundle: true, write: false, format: 'iife', target: 'es2020', minify: false, banner: { js: 'var process = { env: {} };' },
  plugins: [{ name: 'browser-swap', setup(b) {
    b.onResolve({ filter: /^\.\/data\.js$/ }, () => ({ path: path.join(ROOT, 'web/data-browser.js') }));
    b.onResolve({ filter: /^\.\/llm\.js$/ }, () => ({ path: path.join(ROOT, 'web/llm-browser.js') }));
  } }],
});
let appJs = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'public/app.css'), 'utf8');
let html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="module"'));
const banner = `<div class="demo-banner" role="note"><div><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01"/></svg><span><strong>Online demo.</strong> No AI is connected here: requests you send from the Tenant app are triaged by the keyword rules. Opened inside the Claude app, this page triages them with Claude on your own account (it asks once). The week’s 120 requests and the Test bench are recorded results from the full app’s final run.</span></div></div>`;
const page = `<meta charset="utf-8">
<title>FixFlow Maintenance Triage</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800&display=swap">
<style>${css}</style>
${body.replace('<main id="main" tabindex="-1"></main>', banner + '<main id="main" tabindex="-1"></main>')}
<script>${shim.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>
<script type="module">${appJs.replace(/<\/script/gi, '<\\/script')}</script>`;
fs.writeFileSync(path.join(OUT, 'index.html'), page);
console.log('wrote', OUT, (page.length / 1024).toFixed(0) + ' KB html,', (fs.statSync(path.join(OUT, 'data.json')).size / 1024).toFixed(0) + ' KB data');
