import fs from 'node:fs';
import { loadData } from '../src/data.js';

const { complaints, taxonomy, unitIndex } = loadData();
const data = {
  categories: taxonomy.categories.map(({ code, label, issue_tags }) => ({ code, label, tags: issue_tags.map(({ tag, label }) => ({ tag, label })) })),
  cases: complaints.map((c) => ({
    id: c.id, unit: c.unit, submitted: c.submitted_at.slice(0, 16).replace('T', ' '), channel: c.channel,
    bathrooms: unitIndex[c.unit].bathrooms, household_notes: unitIndex[c.unit].household_notes,
    message: c.text, followup_answer: c.followup_answer, photo: c.photo_note, photo_file: c.photo_file || null,
  })),
};

const htmlFile = new URL('label-cases.html', import.meta.url);
const csvFile = new URL('labeling-sheet.csv', import.meta.url);
const html = fs.readFileSync(htmlFile, 'utf8');
const start = html.indexOf('const DATA = ');
const end = html.indexOf("const KEY = '", start);
if (start === -1 || end === -1) throw new Error('Could not locate the labeler data in the HTML file.');
const encoded = JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
const refreshed = `${html.slice(0, start)}const DATA = ${encoded};\n${html.slice(end)}`;

const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
const csv = [
  'id,submitted,channel,unit,bathrooms,household_notes,tenant_message,photo_file,photo_description,needs_followup (Y/N),answer_if_asked,category,issue_tag,priority (P1-P4),escalate_to_manager (Y/N),notes',
  ...data.cases.map((c) => [c.id, c.submitted, c.channel, c.unit, c.bathrooms, c.household_notes, c.message,
    c.photo_file ? `../data/${c.photo_file}` : '', c.photo, '', c.followup_answer, '', '', '', '', ''].map(quote).join(',')),
].join('\n') + '\n';

if (process.argv.includes('--check')) {
  if (html !== refreshed || fs.readFileSync(csvFile, 'utf8') !== csv) {
    throw new Error('Labeling materials are out of sync. Run node labeling/sync-data.mjs.');
  }
} else {
  fs.writeFileSync(htmlFile, refreshed);
  fs.writeFileSync(csvFile, csv);
}
