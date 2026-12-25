#!/usr/bin/env node
// Puts one chapter's finished code in .solutions/chNN/, so you never have to switch branches to see it.
//
// Usage, from the repo root:   node tools/solution.mjs 4
//
// The reference-solutions branch keeps the notes app as it stands after Chapter 47, plus older versions
// of the files that later chapters change. This rebuilds the app as it stood at the end of your chapter,
// or copies a standalone lab, and lists the files you write in that chapter. It changes nothing outside
// .solutions/, which git ignores.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BRANCH = 'reference-solutions';
// Files you write from nothing, so no starter brings them: the chapter that adds each one.
const WRITTEN = { Procfile: 5, '.gcloudignore': 5, 'migrations/004_note_tags_by_tag.sql': 12, 'postmortems/2026-12-18-postgres-down.md': 38 };
const SEALED = [56, 58, 59, 60]; // chapters whose follow-ups you're meant to meet with a timer running
const NOT_YOURS = /^(\.github\/|arm-mutants\.py$|README\.md$)/; // kept on the branch for other jobs

const git = (...args) => execFileSync('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const pad = (n) => String(n).padStart(2, '0');
const chapterOf = (name) => Number(name.slice(2, 4));
const fail = (message) => { console.error(message); process.exit(1); };

// Every file under a folder, as paths relative to it.
function filesIn(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => relative(dir, join(e.parentPath, e.name)));
}

// Unpacks a folder of a branch into dir. git archive keeps each file's mode, so scripts stay executable.
function unpack(ref, paths, dir) {
  const tar = join(dir, 'files.tar');
  git('archive', '--output', tar, ref, ...paths);
  execFileSync('tar', ['-xf', tar, '-C', dir]);
  rmSync(tar);
}

const n = Number(process.argv[2]);
if (!Number.isInteger(n) || n < 1 || n > 60) fail('Give a chapter from 1 to 60, such as: node tools/solution.mjs 4');

try {
  git('fetch', '--quiet', 'origin', `+refs/heads/${BRANCH}:refs/remotes/origin/${BRANCH}`, '+refs/heads/main:refs/remotes/origin/main');
} catch (err) {
  const known = (() => { try { git('rev-parse', '--verify', `origin/${BRANCH}`); return true; } catch { return false; } })();
  if (!known) fail(`Can't fetch the ${BRANCH} branch:\n${err.stderr}`);
  console.error("Can't reach GitHub, so this uses the copy from your last fetch.\n");
}

const temp = mkdtempSync(join(tmpdir(), 'solution-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
unpack(`origin/${BRANCH}`, ['solutions'], temp);
unpack('origin/main', ['starters'], temp);
const app = join(temp, 'solutions/notes-app');
const earlier = join(temp, 'solutions/earlier-versions');
const starters = readdirSync(join(temp, 'starters')).filter((d) => /^ch\d\d$/.test(d)).map(chapterOf).sort((a, b) => a - b);
const starterFiles = new Map(starters.map((c) => [c, new Set(filesIn(join(temp, `starters/ch${pad(c)}`)))]));

// The older versions, by path: ch05-app.mjs is app.mjs at the end of Chapter 5, and ch05/test/x is test/x.
const versions = new Map();
for (const file of filesIn(earlier)) {
  const path = file.slice(5);
  versions.set(path, [...(versions.get(path) ?? []), { chapter: chapterOf(file), file: join(earlier, file) }]);
}

// The notes app at the end of chapter c: a Map from each path to the file that holds it.
function appAt(c) {
  const at = new Map();
  for (const path of filesIn(app)) {
    if (NOT_YOURS.test(path) || (WRITTEN[path] ?? 0) > c) continue;
    const brings = starters.filter((s) => starterFiles.get(s).has(path));
    const replaced = brings.find((s) => s > c) ?? Infinity; // a later chapter's starter brings this path
    const version = (versions.get(path) ?? []).filter((v) => v.chapter >= c && v.chapter < replaced)
      .sort((a, b) => a.chapter - b.chapter)[0];
    const last = brings.filter((s) => s <= c).at(-1);
    if (version) at.set(path, version.file);
    else if (replaced === Infinity) at.set(path, join(app, path));
    else if (last) at.set(path, join(temp, `starters/ch${pad(last)}`, path)); // complete as it came
  }
  // A lock file fits one package.json only.
  const from = (path) => (versions.get(path) ?? []).find((v) => v.file === at.get(path))?.chapter;
  if (from('package.json') !== from('package-lock.json')) at.delete('package-lock.json');
  return at;
}

const same = (a, b) => existsSync(a) && existsSync(b) && readFileSync(a).equals(readFileSync(b));
const out = join(ROOT, '.solutions', `ch${pad(n)}`);
const work = []; // this chapter's files, as paths from the repo root
rmSync(out, { recursive: true, force: true });
const put = (from, path) => { mkdirSync(dirname(join(out, path)), { recursive: true }); copyFileSync(from, join(out, path)); };

if (n === 3 || starters.includes(n)) {
  const end = appAt(n);
  for (const [path, file] of end) put(file, join('notes-app', path));
  const before = n === 3 ? null : appAt(n - 1);
  for (const [path, file] of end) {
    const given = join(temp, `starters/ch${pad(n)}`, path);
    const start = existsSync(given) ? given : before?.get(path);
    if (n === 3 ? path === 'app.mjs' : !start || !same(start, file)) if (path !== 'package-lock.json') work.push(join('notes-app', path));
  }
}
const lab = readdirSync(join(temp, 'solutions/labs')).find((d) => chapterOf(d) === n);
if (lab) {
  const solved = join(temp, 'solutions/labs', lab);
  // The branch keeps only the solved files of some labs, so the rest come from your copy.
  for (const path of git('ls-files', '-z', `labs/${lab}`).toString().split('\0').filter(Boolean)) {
    if (existsSync(join(ROOT, path))) put(join(ROOT, path), path);
  }
  for (const path of filesIn(solved)) {
    if (NOT_YOURS.test(path)) continue;
    put(join(solved, path), join('labs', lab, path));
    if (!same(join(ROOT, 'labs', lab, path), join(solved, path))) work.push(join('labs', lab, path));
  }
}

const label = (path) => (!existsSync(join(ROOT, path)) ? 'not in your folder' : same(join(ROOT, path), join(out, path)) ? 'same as yours' : 'differs from yours');
const width = Math.max(0, ...work.map((p) => p.length));
console.log(`Chapter ${n}'s finished code is in .solutions/ch${pad(n)}/.`);
if (SEALED.includes(n)) console.log('It includes the sealed follow-ups: finish those before you look.');
if (work.length) {
  console.log(`\nWhat you write in this chapter:\n${work.sort().map((p) => `  ${p.padEnd(width)}  ${label(p)}`).join('\n')}`);
  const example = work.find((p) => label(p) === 'differs from yours') ?? work[0];
  console.log(`\nTo compare one, yours in red and the solution in green:\n  git diff --no-index ${example} .solutions/ch${pad(n)}/${example}`);
} else {
  console.log('\nYour files are the same.');
}
