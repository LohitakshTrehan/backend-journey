#!/usr/bin/env node
// Renders a Claude Docs widget module locally, drives its controls, and checks every state.
//
// The connector's own screenshot shows only a widget's first state, in the light theme. This tool
// clicks through the rest, in light and dark, and looks for the mistakes a picture can have: text
// over text, text past the frame or over its box's edge, text without a fill or too small, and
// arrows through a label. The doc's screenshot stays the last check: its font is a little narrower than Inter, used here.
//
// Usage (needs react, react-dom and esbuild, installed anywhere outside the repo):
//   cd <scratch> && npm i react react-dom esbuild
//   WIDGET_LIBS=<scratch>/node_modules node tools/widget_shots.mjs WIDGET.jsx OUT_DIR [STATES.json]
//
// STATES.json is a list of { "name": "...", "do": [ACTION, ...] }; each state starts from a fresh
// page. An ACTION is { "click": "Button text" } (with "times": n), { "slide": [index, value] },
// { "pick": [index, "value"] } for a <select>, { "wait": ms } or { "hover": "css selector" }.
// Without STATES.json, only the first state is rendered. WIDTH=342 renders a phone's column. Prints each state's words and problems,
// and exits 1 if there are any.
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [file, out, statesFile] = process.argv.slice(2);
if (!file || !out || !process.env.WIDGET_LIBS) {
  console.error('usage: WIDGET_LIBS=.../node_modules node tools/widget_shots.mjs WIDGET.jsx OUT_DIR [STATES.json]');
  process.exit(2);
}
const libs = createRequire(path.join(path.resolve(process.env.WIDGET_LIBS), 'x.js'));
const esbuild = libs('esbuild');
const { chromium } = createRequire(import.meta.url)('playwright');
mkdirSync(out, { recursive: true });

// The light values are sampled from the doc's screenshots (2026-12-25); the dark ones approximate its dark page.
const LIGHT = {
  'text-primary': '#191919', 'text-secondary': '#515151', 'surface-1': '#ffffff', 'on-primary': '#ffffff',
  'chart-axis': '#c3c2b7', 'chart-grid': 'rgba(0,0,0,.1)', 'chart-reference': '#8a8980', 'chart-muted': '#c3c2b7',
  'chart-reference-tint': 'rgba(0,0,0,.07)', 'chart-categorical-1': '#2a78d6', 'chart-categorical-2': '#f47230',
  'chart-categorical-3': '#00b894', 'chart-status-good': '#0aac23', 'chart-status-warning': '#fbb315', 'chart-status-critical': '#dc3c3d',
};
const DARK = {
  ...LIGHT, 'text-primary': '#efefef', 'text-secondary': '#b0b0ac', 'surface-1': '#1f1f1e', 'on-primary': '#191919',
  'chart-axis': '#5c5b55', 'chart-grid': 'rgba(255,255,255,.12)', 'chart-reference': '#8a8980', 'chart-muted': '#5c5b55',
  'chart-reference-tint': 'rgba(255,255,255,.08)', 'chart-categorical-1': '#338ced',
};
const css = (t) => Object.entries(t).map(([k, v]) => `--cds-${k}:${v}`).join(';');

const code = readFileSync(file, 'utf8');
const used = [...new Set([...code.matchAll(/--cds-([\w-]+)/g)].map((m) => m[1]))].filter((t) => !(t in LIGHT));
if (used.length) console.log(`tokens this tool doesn't know (add them): ${used.join(', ')}`);
const literals = [...new Set([...code.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(/g)].map((m) => m[0]))];
const bundle = await esbuild.build({
  stdin: {
    contents: `import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
const claude = { Visualize: ({ sources, children }) => children({ ...Object.fromEntries(Object.entries(sources).map(([k, s]) => [k, s.data])), datum: () => ({}) }) };
${code.replace('export default', 'const Widget =')}
createRoot(document.getElementById('root')).render(<Widget/>);`,
    loader: 'jsx', resolveDir: path.dirname(path.resolve(process.env.WIDGET_LIBS)),
  },
  bundle: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'error',
});
const html = (tokens, bg) => `<!doctype html><style>:root{${css(tokens)}}body{margin:0;background:${bg};font-family:Inter,"DejaVu Sans",sans-serif}#root{width:${width}px}svg{display:block;width:100%}button:disabled{opacity:.45}</style><div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`;

const width = Number(process.env.WIDTH ?? 672); // the doc's column; WIDTH=342 is a phone's
const states = [{ name: 'default', do: [] }, ...(statesFile ? JSON.parse(readFileSync(statesFile, 'utf8')) : [])];
const browser = await chromium.launch();
let bad = 0;
const all = [];
if (literals.length) { bad += 1; console.log(`literal colors: ${literals.join(', ')}`); }

async function run({ theme, tokens, bg, state }) {
    const page = await browser.newPage({ viewport: { width: 700, height: 900 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
    await page.setContent(html(tokens, bg));
    for (const a of state.do) {
      if (a.click) for (let i = 0; i < (a.times ?? 1); i += 1) await page.getByRole('button', { name: a.click, exact: true }).click({ timeout: 3000 });
      if (a.slide) await page.locator('input[type=range]').nth(a.slide[0]).fill(String(a.slide[1]));
      if (a.pick) await page.locator('select').nth(a.pick[0]).selectOption(a.pick[1]);
      if (a.wait) await page.waitForTimeout(a.wait);
      if (a.hover) await page.locator(a.hover).first().hover();
    }
    await page.waitForTimeout(state.do.length ? 700 : 100); // transitions end
    const found = await page.evaluate((width) => {
      const problems = [];
      const svg = document.querySelector('svg');
      if (!svg) return { problems: ['no svg'], words: [] };
      const frame = svg.getBoundingClientRect();
      const scale = frame.width / svg.viewBox.baseVal.width;
      if (svg.getAttribute('role') !== 'img' || !svg.getAttribute('aria-label')) problems.push('svg has no role or aria-label');
      const shown = (el) => { for (let e = el; e && e !== svg.parentNode; e = e.parentNode) { const s = getComputedStyle(e); if (Number(s.opacity) < 0.05 || s.display === 'none' || s.visibility === 'hidden') return false; } return true; };
      const texts = [...svg.querySelectorAll('text')].filter((t) => t.textContent.trim() && shown(t)).map((el) => ({ el, words: el.textContent.trim(), r: el.getBoundingClientRect(), size: parseFloat(getComputedStyle(el).fontSize) }));
      for (const t of texts) {
        const filled = t.el.closest('[fill]:not([fill=none])');
        if (!filled) problems.push(`no fill: "${t.words}"`);
        if (t.size < 11.5) problems.push(`small (${t.size}): "${t.words}"`);
        if (t.r.left < frame.left - 0.5 || t.r.right > frame.right + 0.5 || t.r.top < frame.top || t.r.bottom > frame.bottom + 0.5) problems.push(`past the frame: "${t.words}"`);
      }
      const hit = (a, b, pad = 0) => a.left < b.right - pad && b.left < a.right - pad && a.top < b.bottom - pad && b.top < a.bottom - pad;
      for (let i = 0; i < texts.length; i += 1) for (let j = i + 1; j < texts.length; j += 1) {
        if (hit(texts[i].r, texts[j].r, 2)) problems.push(`text over text: "${texts[i].words}" and "${texts[j].words}"`);
      }
      // A label that crosses a box's left or right edge, or its top or bottom one.
      for (const box of svg.querySelectorAll('rect')) {
        if (!shown(box) || box.closest('defs')) continue;
        const b = box.getBoundingClientRect();
        if (b.width < 24 * scale || b.height < 14 * scale) continue;
        for (const t of texts) {
          const ink = { left: t.r.left, right: t.r.right, top: t.r.top + t.r.height * 0.22, bottom: t.r.bottom - t.r.height * 0.22 };
          const yIn = ink.top < b.bottom && ink.bottom > b.top, xIn = ink.left < b.right && ink.right > b.left;
          if (!yIn || !xIn) continue;
          if (ink.left < b.left - 0.5 || ink.right > b.right + 0.5 || ink.top < b.top - 0.5 || ink.bottom > b.bottom + 0.5) problems.push(`over a box's edge: "${t.words}"`);
          else if (ink.left < b.left + 3 || ink.right > b.right - 3) problems.push(`tight in its box: "${t.words}"`);
        }
      }
      // A line or path that runs through a label: sample points along it.
      for (const line of svg.querySelectorAll('line, path, polyline')) {
        if (!shown(line) || line.closest('defs') || line.dataset.under !== undefined) continue;
        if (getComputedStyle(line).stroke === 'none') continue;
        if (line.getAttribute('d') === '') continue; // an empty path has no points
        const n = Math.max(2, Math.ceil(line.getTotalLength() / 3)), m = line.getScreenCTM();
        for (const t of texts) {
          for (let i = 0; i <= n; i += 1) {
            const p = line.getPointAtLength((line.getTotalLength() * i) / n).matrixTransform(m);
            if (p.x > t.r.left + 1 && p.x < t.r.right - 1 && p.y > t.r.top + t.r.height * 0.25 && p.y < t.r.bottom - t.r.height * 0.25) { problems.push(`a line through: "${t.words}"`); break; }
          }
        }
      }
      if (document.getElementById('root').scrollWidth > width) problems.push(`wider than the column: ${document.getElementById('root').scrollWidth}`);
      for (const c of document.querySelectorAll('input, select')) if (!c.labels?.length && !c.getAttribute('aria-label')) problems.push('a control without a label');
      return { problems: [...new Set(problems)], words: texts.map((t) => t.words) };
    }, width);
    const problems = [...errors, ...found.problems];
    await page.locator('#root').screenshot({ path: path.join(out, `${state.name}-${theme}.png`) });
    await page.close();
    return { theme, state: state.name, words: found.words, problems };
}

// Six pages at a time; the results stay in the order of STATES.json.
const jobs = [['light', LIGHT, '#ffffff'], ['dark', DARK, '#1f1f1e']].flatMap(([theme, tokens, bg]) => states.map((state) => ({ theme, tokens, bg, state })));
const results = new Array(jobs.length);
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => { while (next < jobs.length) { const i = next; next += 1; results[i] = await run(jobs[i]); } }));
for (const r of results) {
  bad += r.problems.length;
  if (r.theme === 'light') all.push({ state: r.state, words: r.words, problems: r.problems });
  if (r.problems.length) console.log(`${r.state} (${r.theme}):\n  ${r.problems.join('\n  ')}`);
}
console.log(`${states.length} states in light and dark, ${bad} problems`);
writeFileSync(path.join(out, 'words.json'), JSON.stringify(all, null, 1));
await browser.close();
process.exit(bad ? 1 : 0);
