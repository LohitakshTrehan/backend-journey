#!/usr/bin/env node
// Checks the pages that tools/widget_pages.mjs builds, as a reader opens them: from disk, offline.
//
// For each page, in Chromium with the network blocked:
//   - it was built from the source.jsx beside it, and asks for nothing but itself and shared/react.js;
//   - no console message or error, in light and dark, at a desk's width and at a phone's (342 px);
//   - nothing is wider than a phone except the drawing, which slides; words are at least 10 px high,
//     and stand out from what is behind them (4.5 to 1, or a light widget's own colors);
//   - every button and slider changes something. The same steps then run on the widget built the way
//     widget_shots.mjs builds it, and the two must show the same thing after every one of them;
//   - its first state looks like the picture in book/images/, as far as small, blurred copies can
//     tell: over all 160 pictures the difference was at most 11.5, and one step away it was over 12
//     in 409 of 437 states (2026-12-25). So also look at the sheet it writes: OUT/<name>.png has the
//     picture, the page, the page in dark, and the page on a phone in light and dark.
// And for the whole book: every link to a page, and every picture, points to a file; every page has
// one link, right under its picture; and every interactive picture has a page.
//
// Usage: WIDGET_LIBS=<scratch>/node_modules node tools/check_pages.mjs OUT_DIR [NAME...]
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { names, page as pageOf } from './widget_pages.mjs';

const [out, ...wanted] = process.argv.slice(2);
if (!out || !process.env.WIDGET_LIBS) { console.error('usage: WIDGET_LIBS=.../node_modules node tools/check_pages.mjs OUT_DIR [NAME...]'); process.exit(2); }
const BOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), '../book');
const esbuild = createRequire(path.join(path.resolve(process.env.WIDGET_LIBS), 'x.js'))('esbuild');
const { chromium } = createRequire(import.meta.url)('playwright');
const STEPS = Number(process.env.STEPS ?? 80), PHONE = 342;
mkdirSync(out, { recursive: true });
let bad = 0;
const report = (name, problems) => { bad += problems.length; if (problems.length) console.log(`${name}:\n  ${problems.join('\n  ')}`); };

function checkLinks() {
  const problems = [], linked = [], without = [];
  for (const file of readdirSync(BOOK, { recursive: true }).filter((f) => f.endsWith('.md'))) {
    const dir = path.dirname(path.join(BOOK, file)), text = readFileSync(path.join(BOOK, file), 'utf8');
    for (const [, to] of text.matchAll(/\]\(([^)\s]*(?:images|assets)\/[^)\s]+)\)/g)) if (!to.startsWith('http') && !existsSync(path.resolve(dir, to))) problems.push(`${file}: ${to} doesn't exist`);
    for (const m of text.matchAll(/^( *)!\[[^\]]*\]\((\S*)images\/([\w-]+)\.png\)\n\n\1\*(\[Click here[^\n]*|Interactive in[^\n]*)/gm)) {
      const name = m[3], to = m[4].match(/\]\((\S*assets\/([\w-]+)\/index\.html)\)/);
      if (!to) without.push(name);
      else if (to[2] !== name) problems.push(`${file}: ${name}'s line opens ${to[2]}`);
      else linked.push(name);
    }
  }
  const total = [...readdirSync(BOOK, { recursive: true })].filter((f) => f.endsWith('.md')).reduce((n, f) => n + [...readFileSync(path.join(BOOK, f), 'utf8').matchAll(/\]\(\S*assets\/[\w-]+\/index\.html/g)].length, 0);
  if (total !== linked.length) problems.push(`${total} links to pages, but only ${linked.length} right under their picture`);
  for (const name of names()) if (linked.filter((l) => l === name).length !== 1) problems.push(`${name}: ${linked.filter((l) => l === name).length} links to it`);
  if (readdirSync(path.join(BOOK, 'assets'), { recursive: true }).some((f) => f.endsWith('.md'))) problems.push('a .md file under book/assets: Chapters 43 and 54 would read it as the book');
  for (const name of without) problems.push(`${name}: interactive, but its line has no link to a page`);
  report('links', problems);
  console.log(`${linked.length} pictures link to their page`);
}

// The widget as widget_shots.mjs draws it: another build, with React's development version.
async function reference(code) {
  const built = await esbuild.build({
    stdin: { contents: `import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';\nimport { createRoot } from 'react-dom/client';\n${code.replace('export default', 'const Widget =')}\ncreateRoot(document.getElementById('root')).render(<Widget/>);`, loader: 'jsx', resolveDir: path.dirname(path.resolve(process.env.WIDGET_LIBS)) },
    bundle: true, write: false, jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'error',
  });
  return `<!doctype html><meta name="viewport" content="width=device-width"><div id="root"></div><script>${built.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`;
}

// What the widget shows, without the box and the hint the page adds around its drawing.
const shown = (page) => page.evaluate(() => {
  const root = document.getElementById('root').cloneNode(true);
  root.querySelectorAll('.hint').forEach((e) => e.remove());
  root.querySelectorAll('.drawing').forEach((e) => e.replaceWith(...e.childNodes));
  return root.innerHTML + [...document.querySelectorAll('input')].map((i) => i.value).join();
});

const SELECTOR = 'button, input, select';
const controls = (page) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e, i) => ({ i, tag: e.tagName, off: e.disabled, name: e.getAttribute('aria-label') ?? (e.tagName === 'BUTTON' ? e.textContent : e.labels?.[0]?.textContent.replace(/[\d.,]+/g, '#')) ?? `${e.tagName} ${i}`, min: Number(e.min), max: Number(e.max), step: Number(e.step) || 1 })), SELECTOR);
async function act(page, a, step) {
  await page.evaluate((n) => { window.draw = n; }, (step * 0.618) % 1); // the same luck in both builds
  const target = page.locator(SELECTOR).nth(a.i);
  if (a.to === undefined) await target.click({ timeout: 3000 }); else await target.fill(String(a.to));
  await page.clock.runFor(a.wait ?? 0);
}

async function checkPage(browser, name) {
  const problems = [], dir = path.join(BOOK, 'assets', name), url = pathToFileURL(path.join(dir, 'index.html')).href;
  const code = readFileSync(path.join(dir, 'source.jsx'), 'utf8');
  if (readFileSync(path.join(dir, 'index.html'), 'utf8') !== pageOf(name, code, esbuild)) problems.push('index.html is not what source.jsx builds: run widget_pages.mjs build');

  const open = async (options, load) => {
    const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 672, height: 900 }, ...options });
    await context.setOffline(true);
    const page = await context.newPage(), asked = [];
    page.on('request', (r) => { if (!r.url().startsWith('data:')) asked.push(r.url()); });
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (!load || m.type() === 'error') problems.push(`console: ${m.text().slice(0, 200)}`); });
    await page.addInitScript(() => { window.draw = 0.5; Math.random = () => window.draw; }); // one draw a step: see act
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    if (load) { await page.goto('about:blank'); await page.setContent(load); } else await page.goto(url); // init scripts run on a goto
    await page.locator('#root svg').waitFor({ timeout: 5000 }).catch(() => { throw new Error([...problems, 'the widget never drew'].join('; ')); });
    if (!load) {
      const extra = asked.filter((u) => u !== url && u !== new URL('../shared/react.js', url).href);
      if (extra.length || asked.length !== 2) problems.push(`asked for ${asked.join(', ')}`);
    }
    return page;
  };

  // Light and dark, at a desk and on a phone.
  const shots = {}, faint = {};
  for (const [look, options] of Object.entries({
    light: {}, dark: { colorScheme: 'dark' },
    phone: { viewport: { width: PHONE, height: 800 }, isMobile: true, hasTouch: true }, 'phone-dark': { viewport: { width: PHONE, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'dark' },
  })) {
    const page = await open(options);
    const layout = await page.evaluate(() => {
      const found = [], wide = document.documentElement.clientWidth, drawing = document.querySelector('.drawing');
      if (document.documentElement.scrollWidth > wide) found.push(`the page is ${document.documentElement.scrollWidth} px wide`);
      const words = [...document.querySelectorAll('#root *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && e.getClientRects().length);
      const boxes = words.map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { text: e.textContent.trim(), x: b.x + scrollX, y: b.y + scrollY, w: b.width, h: b.height, inDrawing: drawing.contains(e), size: parseFloat(getComputedStyle(e).fontSize) * (e.ownerSVGElement ? e.ownerSVGElement.getBoundingClientRect().width / e.ownerSVGElement.viewBox.baseVal.width : 1) }; });
      for (const b of boxes) {
        if (b.size < 10) found.push(`${b.size.toFixed(1)} px: "${b.text}"`);
        if (!b.inDrawing && (b.x < -0.5 || b.x + b.w > wide + 0.5)) found.push(`past the edge: "${b.text}"`);
      }
      for (const e of document.querySelectorAll('button, input, select')) { const r = e.getBoundingClientRect(); if (r.left < 0 || r.right > wide) found.push(`a control past the edge: "${e.textContent}"`); }
      return { found, boxes };
    });
    problems.push(...layout.found.map((f) => `${look}: ${f}`));
    const png = await page.screenshot({ fullPage: true });
    shots[look] = png.toString('base64');
    if (look === 'light' || look === 'dark') faint[look] = await lowContrast(browser, shots[look], layout.boxes);
    if (look === 'light') shots.root = (await page.locator('#root').screenshot()).toString('base64');
    await page.context().close();
  }
  for (const [text, ratio] of faint.dark) if (!faint.light.has(text)) problems.push(`dark: ${ratio.toFixed(1)} to 1: "${text}"`);

  // Every control, then the same steps on the reference.
  const page = await open(), same = await open({}, await reference(code));
  if (await shown(page) !== await shown(same)) problems.push('the first state differs from the reference build');
  let seed = 7;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  const worked = new Map(), first = await controls(page);
  const plan = first.flatMap((c) => c.tag === 'INPUT' ? [{ i: c.i, to: c.max }, { i: c.i, to: c.min }] : c.off ? [] : [{ i: c.i }]);
  let before = await shown(page), steps = 0;
  for (; steps < STEPS + plan.length && first.length; steps += 1) {
    const now = await controls(page), ready = now.filter((c) => !c.off);
    for (const c of now) if (!worked.has(c.name)) worked.set(c.name, false);
    if (!ready.length) { problems.push(`no control left to use after ${steps} steps`); break; }
    let a = plan[steps];
    if (!a || !now[a.i] || now[a.i].off) {
      const idle = ready.filter((c) => !worked.get(c.name)), from = idle.length && random() < 0.5 ? idle : ready, c = from[Math.floor(random() * from.length)];
      a = { i: c.i, ...(c.tag === 'INPUT' && { to: Number((c.min + c.step * Math.floor(random() * ((c.max - c.min) / c.step + 1))).toFixed(6)) }) };
    }
    a.wait = random() < 0.5 ? 0 : 1500; // half the time, let Play run
    const what = `"${now[a.i].name}"${a.to === undefined ? '' : ` to ${a.to}`}`;
    try { await act(page, a, steps); await act(same, a, steps); } catch (e) { problems.push(`step ${steps}, ${what}: ${e.message.split('\n')[0]}`); break; }
    const after = await shown(page);
    if (after !== before) worked.set(now[a.i].name, true);
    if (after !== await shown(same)) { problems.push(`step ${steps}, ${what}: differs from the reference build`); break; }
    const odd = (await page.locator('#root').innerText()).match(/.{0,30}\b(?:NaN|undefined|Infinity|\[object)\b.{0,20}/);
    if (odd) problems.push(`step ${steps}, ${what}: shows "${odd[0]}"`);
    before = after;
  }
  for (const [c, ok] of worked) if (!ok) problems.push(`"${c}" never changed anything in ${steps} steps`);
  await page.context().close(); await same.context().close();

  const { difference, taller } = await compare(browser, name, shots);
  if (difference > 12 || Math.abs(taller) > 24) problems.push(`the first state may not match the picture: difference ${difference.toFixed(1)}, ${taller} px taller; look at its sheet`);
  report(name, [...new Set(problems)]);
  return { name, difference, taller, controls: worked.size, steps };
}

// Words whose color is close to what is behind them, from the screenshot's own pixels.
async function lowContrast(browser, png, boxes) {
  const page = await browser.newPage();
  const found = await page.evaluate(async ({ png, boxes }) => {
    const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0);
    const light = ([r, g, b]) => [r, g, b].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const low = [];
    for (const b of boxes) {
      const w = Math.round(b.w * 2), h = Math.round(b.h * 1.2), x = Math.round(b.x * 2), y = Math.round(b.y * 2 + b.h * 0.4);
      if (w < 2 || h < 2) continue;
      const { data } = c.getImageData(x, y, w, h), seen = new Map();
      for (let i = 0; i < data.length; i += 4) { const k = `${data[i]},${data[i + 1]},${data[i + 2]}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
      const back = light([...seen].sort((p, q) => q[1] - p[1])[0][0].split(',').map(Number));
      const best = Math.max(...[...seen.keys()].map((k) => light(k.split(',').map(Number))).map((l) => (Math.max(l, back) + 0.05) / (Math.min(l, back) + 0.05)));
      if (best < 4.5) low.push([b.text, best]);
    }
    return low;
  }, { png, boxes });
  await page.close();
  return new Map(found);
}

async function compare(browser, name, shots) {
  const page = await browser.newPage();
  const picture = readFileSync(path.join(BOOK, 'images', `${name}.png`)).toString('base64');
  const result = await page.evaluate(async ({ picture, shots }) => {
    const load = async (b) => { const i = new Image(); i.src = `data:image/png;base64,${b}`; await i.decode(); return i; };
    const [doc, root, light, dark, phone, night] = await Promise.all([picture, shots.root, shots.light, shots.dark, shots.phone, shots['phone-dark']].map(load));
    // Both at a quarter of a phone's pixels, then the tile, about 50 px square in the book, that differs the most.
    const W = 224, T = 16, H = Math.floor((Math.min(doc.height, root.height) / 1344) * (W / T)) * T;
    const small = (img) => { const c = new OffscreenCanvas(W, H).getContext('2d'); c.imageSmoothingQuality = 'high'; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.filter = 'blur(2px)'; c.drawImage(img, 0, 0, W, (img.height / img.width) * W); return c.getImageData(0, 0, W, H).data; };
    const a = small(doc), b = small(root);
    let difference = 0;
    for (let ty = 0; ty < H; ty += T) for (let tx = 0; tx < W; tx += T) {
      let sum = 0;
      for (let y = ty; y < ty + T; y += 1) for (let x = tx; x < tx + T; x += 1) for (let k = 0; k < 3; k += 1) sum += Math.abs(a[(y * W + x) * 4 + k] - b[(y * W + x) * 4 + k]);
      difference = Math.max(difference, sum / (T * T * 3));
    }
    const canvas = document.createElement('canvas'), tall = Math.max(doc.height, light.height, phone.height) / 2;
    canvas.width = 672 * 3 + 342 * 2 + 80; canvas.height = tall; document.body.style.margin = 0; document.body.append(canvas);
    const c = canvas.getContext('2d'); c.fillStyle = '#d9a'; c.fillRect(0, 0, canvas.width, tall);
    let x = 0; for (const img of [doc, light, dark, phone, night]) { c.drawImage(img, x, 0, img.width / 2, img.height / 2); x += img.width / 2 + 20; }
    return { difference, taller: (root.height - doc.height) / 2, width: canvas.width, height: tall };
  }, { picture, shots });
  await page.setViewportSize({ width: result.width, height: Math.ceil(result.height) });
  await page.locator('canvas').screenshot({ path: path.join(out, `${name}.png`) });
  await page.close();
  return result;
}

checkLinks();
const todo = wanted.length ? wanted : names(), done = [];
const browser = await chromium.launch();
await Promise.all(Array.from({ length: 4 }, async () => { 
  while (todo.length) {
    const name = todo.shift();
    try { done.push(await checkPage(browser, name)); } catch (e) { report(name, [`stopped: ${e.message.split('\n')[0]}`]); }
  }
}));
await browser.close();
done.sort((a, b) => b.difference - a.difference);
if (process.env.VERBOSE) for (const d of done) console.log(`${d.name}: ${d.controls} controls, ${d.steps} steps, difference ${d.difference.toFixed(1)}, ${d.taller} px taller`);
console.log(`${done.length} pages, ${done.reduce((n, d) => n + d.steps, 0)} steps, ${bad} problems`);
process.exit(bad ? 1 : 0);
