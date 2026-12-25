#!/usr/bin/env node
// Turns the book's interactive widgets into pages that open from a clone, offline, by double-click.
//
// The widget in the Claude Doc is the only version anyone edits. Its code is saved here as it is, and
// each page is built from that: never edit an index.html, or a source.jsx, by hand.
//
//   book/assets/shared/react.js          React and ReactDOM, once, for every page
//   book/assets/<picture>/source.jsx     the widget's code, byte for byte (plus a last line end)
//   book/assets/<picture>/index.html     the page; <picture> is the file's name in book/images/
//
// Usage (react, react-dom and esbuild are installed outside the repo):
//   cd <scratch> && npm i react react-dom esbuild
//   export WIDGET_LIBS=<scratch>/node_modules
//   node tools/widget_pages.mjs save RESULT...   code from saved Claude Docs reads into source.jsx
//   node tools/widget_pages.mjs build [NAME...]  pages from source.jsx (every one, when none is named)
//   node tools/widget_pages.mjs react            the shared file, only to change React's version
//
// RESULT is the file a `read` of a widget, or a `batch` of reads, was saved to. One batch can read
// 60 widgets, and a result that large is saved to a file instead of filling the conversation.
// `save` finds each widget's folder through DIAGRAMS in postprocess_book.py, by its title, and skips
// the ones with nothing to click. Check the pages afterwards with tools/check_pages.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DARK, LIGHT, css, tokensIn } from './widget_theme.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'book/assets');
const libs = () => {
  if (!process.env.WIDGET_LIBS) throw new Error('set WIDGET_LIBS to a node_modules folder with react, react-dom and esbuild');
  return createRequire(path.join(path.resolve(process.env.WIDGET_LIBS), 'x.js'));
};
const fail = (message) => { console.error(message); process.exit(1); };

// Hooks a widget may use. The doc gives them to it; the page takes them from React.
const HOOKS = ['useState', 'useEffect', 'useRef', 'useMemo', 'useCallback'];

const STYLE = `
:root { color-scheme: light dark; ${css(LIGHT)} }
@media (prefers-color-scheme: dark) { :root { ${css(DARK)} } }
body { margin: 0; background: var(--cds-surface-1); color: var(--cds-text-primary); font-family: Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
main { max-width: 672px; margin: 24px auto; }
svg { display: block; width: 100%; }
svg text { font-family: inherit; } /* as in the doc, where a font set as an attribute has no effect */
.drawing { padding-bottom: 6px; } /* the space the doc leaves there */
button:disabled { opacity: .45; }
/* The doc's slider, measured in its screenshots: a 4 px track, and a 10 px knob in a 2 px ring. */
input[type=range] { appearance: none; height: 16px; margin: 0; background: none; cursor: pointer; }
input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--cds-text-primary) 10%, var(--cds-surface-1)); }
input[type=range]::-moz-range-track { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--cds-text-primary) 10%, var(--cds-surface-1)); }
input[type=range]::-webkit-slider-thumb { appearance: none; box-sizing: border-box; width: 14px; height: 14px; margin-top: -5px; border: 2px solid var(--cds-surface-1); border-radius: 50%; background: var(--cds-chart-categorical-1); box-shadow: 0 1px 3px rgba(0, 0, 0, .2); }
input[type=range]::-moz-range-thumb { box-sizing: border-box; width: 14px; height: 14px; border: 2px solid var(--cds-surface-1); border-radius: 50%; background: var(--cds-chart-categorical-1); box-shadow: 0 1px 3px rgba(0, 0, 0, .2); }
.hint { display: none; }
/* A phone: the drawing keeps the size it has in the book and slides sideways, so its words stay readable. */
@media (max-width: 600px) {
  main { margin: 12px auto; }
  .drawing { overflow-x: auto; }
  label, input { min-width: 0; } /* a slider may shrink */
  .drawing svg { width: 672px; }
  .hint { display: block; margin: 4px 21px 12px; font-size: 13px; color: var(--cds-text-secondary); }
}
`.trim();

const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const label = (name) => {
  const [, kind, n] = name.match(/^(ch|part-)(\d+)/) ?? fail(`${name}: a page is named after its picture, such as ch20-ring`);
  return kind === 'ch' ? `Chapter ${Number(n)}` : `Part ${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'][n - 1]}`;
};

export function page(name, code, esbuild) {
  const unknown = tokensIn(code).filter((t) => !(t in LIGHT));
  if (unknown.length) fail(`${name}: colors widget_theme.mjs doesn't know: ${unknown.join(', ')}`);
  if (!code.includes('export default ')) fail(`${name}: no export default`);
  const taken = ['bookElement', 'BookWidget'].filter((word) => new RegExp(`\\b${word}\\b`).test(code));
  if (taken.length) fail(`${name}: uses a name the page needs: ${taken.join(', ')}`);
  const js = esbuild.transformSync(code.replace('export default ', 'const BookWidget = '), {
    loader: 'jsx', jsx: 'transform', jsxFactory: 'bookElement', jsxFragment: 'React.Fragment', charset: 'utf8', target: 'es2022', logLevel: 'error',
  }).code.trim();
  const title = titleOf(name);
  return `<!doctype html>
<!-- Built by tools/widget_pages.mjs from source.jsx, the widget's code in the living book. Don't edit this file. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · ${label(name)}</title>
<link rel="icon" href="data:,">
<style>
${STYLE}
</style>
</head>
<body>
<main id="root">This picture needs JavaScript and the file ../shared/react.js, so open it from a clone of the repo.</main>
<script src="../shared/react.js"></script>
<script>
(() => {
'use strict';
const { ${HOOKS.join(', ')} } = React;
// Puts the drawing in a box of its own, so that a phone can slide it sideways.
const bookElement = (type, props, ...children) => type !== 'svg' ? React.createElement(type, props, ...children)
  : React.createElement(React.Fragment, null,
    React.createElement('div', { className: 'drawing' }, React.createElement('svg', props, ...children)),
    React.createElement('p', { className: 'hint' }, 'Slide the drawing sideways to see all of it.'));

${js.replaceAll('</script', '<\\/script')}

ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(BookWidget));
})();
</script>
</body>
</html>
`;
}

let pictures; // a picture's title in the doc → its name
const diagrams = () => pictures ??= Object.entries(JSON.parse(execFileSync('python3', ['-c', 'import json, postprocess_book as p; print(json.dumps(p.DIAGRAMS))'], { cwd: path.join(ROOT, 'tools'), encoding: 'utf8' })))
  .map(([start, file]) => [start, file.replace(/\.png$/, '')]);

// The picture's title as the book's Markdown has it, which is the drawing's aria-label.
function titleOf(name) {
  for (const file of readdirSync(path.join(ROOT, 'book'), { recursive: true }).filter((f) => f.endsWith('.md'))) {
    const found = readFileSync(path.join(ROOT, 'book', file), 'utf8').match(new RegExp(`!\\[([^\\]]*)\\]\\(\\S*images/${name}\\.png\\)`));
    if (found) return found[1];
  }
  return fail(`${name}: no picture book/images/${name}.png in any chapter`);
}

// The connector puts dots into text that might pass for its own tool-call tags, and says so in a
// `callTagNote` beside the result. Such a result can have `x={.(LATE)}` where the doc has
// `x={T(LATE)}`, and a second one can have the same dot (2026-12-25), so it's never saved: read its
// widgets again, ten or so at a time, until the note is gone.
function save(files) {
  const reads = new Map(); // name → every different code read without the note
  const still = new Set(); // the names of the widgets with nothing to click
  let bad = 0;
  const complain = (message) => { bad += 1; console.error(message); };
  for (const file of files) {
    const parts = JSON.parse(readFileSync(file, 'utf8'));
    for (const result of Array.isArray(parts) ? parts.map((p) => p.text).filter((t) => t.startsWith('{')).map((t) => JSON.parse(t)) : [parts]) {
      for (const { value } of result.acks ?? [result]) {
        if (!value?.code) { complain(`${file}: holds something other than a widget's code`); continue; }
        const text = value.code.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
        const hits = diagrams().filter(([start]) => text.includes(start)).map(([, name]) => name);
        if (hits.length !== 1) { complain(`a widget matches ${hits.length} titles in DIAGRAMS: ${text.match(/aria-label=.{0,90}/)?.[0]}`); continue; }
        if (!value.code.includes('useState')) { still.add(hits[0]); continue; }
        if (!reads.has(hits[0])) reads.set(hits[0], new Set());
        if (!result.callTagNote) reads.get(hits[0]).add(value.code);
      }
    }
  }
  for (const [name, copies] of reads) {
    if (copies.size !== 1) { complain(`${name}: not saved, ${copies.size ? 'two reads differ' : 'every read has a callTagNote'}: read it again`); continue; }
    const [agreed] = copies;
    const to = path.join(ASSETS, name, 'source.jsx');
    const code = `${agreed.trimEnd()}\n`, old = existsSync(to) ? readFileSync(to, 'utf8') : null;
    mkdirSync(path.dirname(to), { recursive: true });
    if (old !== code) writeFileSync(to, code);
    console.log(`${name}: ${old === null ? 'saved' : old === code ? 'unchanged' : 'changed'}`);
  }
  if (still.size) console.log(`nothing to click, so no page: ${[...still].join(', ')}`);
  if (bad) process.exitCode = 1;
}

export const names = () => readdirSync(ASSETS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'shared').map((d) => d.name).sort();

function build(wanted) {
  const esbuild = libs()('esbuild');
  for (const name of wanted.length ? wanted : names()) {
    const html = page(name, readFileSync(path.join(ASSETS, name, 'source.jsx'), 'utf8'), esbuild);
    writeFileSync(path.join(ASSETS, name, 'index.html'), html);
    console.log(`${name}: ${(Buffer.byteLength(html) / 1000).toFixed(1)} KB`);
  }
}

// React ships no ready-made browser file any more, so build one: a classic script that sets two
// globals, because browsers refuse to load modules from file://.
function react() {
  const require = libs(), lib = path.resolve(process.env.WIDGET_LIBS);
  const packages = ['react', 'react-dom', 'scheduler'].map((p) => ({ p, version: require(`${p}/package.json`).version, license: readFileSync(path.join(lib, p, 'LICENSE'), 'utf8').trim() }));
  const licenses = [...new Set(packages.map((x) => x.license))];
  const banner = `/*!
Built by tools/widget_pages.mjs with esbuild ${require('esbuild/package.json').version}: ${packages.map((x) => `${x.p} ${x.version}`).join(', ')}, unmodified, minified.
Sets the globals React and ReactDOM. Their license:

${licenses.join('\n\n')}
*/`;
  mkdirSync(path.join(ASSETS, 'shared'), { recursive: true });
  const out = path.join(ASSETS, 'shared/react.js');
  require('esbuild').buildSync({
    stdin: { contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; globalThis.React = React; globalThis.ReactDOM = { createRoot };`, resolveDir: path.dirname(lib) },
    bundle: true, minify: true, format: 'iife', target: 'es2022', define: { 'process.env.NODE_ENV': '"production"' }, legalComments: 'inline', banner: { js: banner }, outfile: out, logLevel: 'error',
  });
  console.log(`shared/react.js: ${(readFileSync(out).length / 1000).toFixed(1)} KB`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [command, ...args] = process.argv.slice(2);
  const run = { save, build, react }[command];
  if (!run) fail('usage: node tools/widget_pages.mjs save RESULT... | build [NAME...] | react');
  run(args);
}
