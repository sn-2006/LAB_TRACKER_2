'use strict';
// Prints the per-case differences between the approved golden master and the candidate as Markdown.
//   node test-support/golden-diff.js [--set default|legacy-enabled] [--out <file.md>] [--title <text>]
// Only cases whose recording changed are listed; for each, only the changed top-level fields.
const fs = require('fs');
const { isDeepStrictEqual } = require('util');
const { setFromArgs } = require('./golden-files');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1];
}

function render(value) {
  return '```json\n' + JSON.stringify(value, null, 2) + '\n```';
}

function diffRecordings(golden, candidate) {
  const out = { changed: [], added: [], removed: [], unchanged: 0 };
  const byName = (list) => new Map(list.map((r) => [r.name, r]));
  const g = byName(golden);
  const c = byName(candidate);
  for (const [name, rec] of c) {
    if (!g.has(name)) { out.added.push(rec); continue; }
    const old = g.get(name);
    if (isDeepStrictEqual(old, rec)) { out.unchanged++; continue; }
    const fields = [...new Set([...Object.keys(old), ...Object.keys(rec)])]
      .filter((k) => !isDeepStrictEqual(old[k], rec[k]))
      .map((k) => ({ field: k, before: old[k], after: rec[k] }));
    out.changed.push({ name, fields });
  }
  for (const name of g.keys()) if (!c.has(name)) out.removed.push(name);
  return out;
}

function toMarkdown(d, title) {
  const lines = [`## ${title}`, '',
    `Changed: ${d.changed.length} · added: ${d.added.length} · removed: ${d.removed.length} · unchanged: ${d.unchanged}`, ''];
  for (const ch of d.changed) {
    lines.push(`### ${ch.name}`, '');
    for (const f of ch.fields) {
      lines.push(`**${f.field}**: before`, '', render(f.before), '', 'after', '', render(f.after), '');
    }
  }
  for (const rec of d.added) lines.push(`### (added) ${rec.name}`, '', render(rec), '');
  for (const name of d.removed) lines.push(`### (removed) ${name}`, '');
  return lines.join('\n');
}

if (require.main === module) {
  const set = setFromArgs();
  if (!fs.existsSync(set.candidate)) {
    console.error(`No candidate found for set "${set.name}": run \`npm run test:update-golden\` first.`);
    process.exit(1);
  }
  // A set without an approved golden file yet (new set) shows every case as added.
  const golden = fs.existsSync(set.golden) ? JSON.parse(fs.readFileSync(set.golden, 'utf8')) : [];
  const candidate = JSON.parse(fs.readFileSync(set.candidate, 'utf8'));
  const md = toMarkdown(diffRecordings(golden, candidate), arg('--title') || `Golden-master candidate differences (${set.name})`);
  const out = arg('--out');
  if (out) fs.writeFileSync(out, md + '\n');
  else process.stdout.write(md + '\n');
}

module.exports = { diffRecordings, toMarkdown };
