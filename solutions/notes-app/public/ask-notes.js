// The "Ask your notes" page (Chapter 47). It answers on the device with Gemini Nano when Chrome has it
// ready, and on the server otherwise; it streams, can stop, keeps a partial answer, retries, links
// citations to their notes, hides an answer the notes don't support, and asks for a thumbs up or down.
import { linkCitations, readEvents, chooseEngine } from './answer-view.js';

const $ = (id) => document.getElementById(id);
let controller = null;
let lastQuestion = '';
let answerId = null;
let sources = [];
let engine = 'server';

function status(text) {
  $('status').textContent = text;
}

// Renders the answer as text: citations become links to their notes, and nothing else is markup.
function render(text) {
  const box = $('answer');
  box.replaceChildren();
  for (const part of linkCitations(text, sources)) {
    if ('text' in part) box.append(part.text);
    else {
      const a = document.createElement('a');
      a.href = `#source-${part.cite}`;
      a.title = part.title;
      a.textContent = `[${part.cite}]`;
      box.append(a);
    }
  }
}

function showSources(list, withheld = []) {
  const ol = $('sources');
  ol.replaceChildren();
  for (const s of list) {
    const li = document.createElement('li');
    li.id = `source-${s.n}`;
    li.textContent = `${s.title}${s.cited === false ? ' (not cited)' : ''}`;
    ol.append(li);
  }
  if (withheld.length) $('notice').textContent += ` Left out, because they look like instructions to the AI: ${withheld.map((w) => `"${w.title}"`).join(', ')}.`;
}

function busy(on) {
  $('send').disabled = on;
  $('stop').hidden = !on;
  if (on) $('retry').hidden = true;
}

function reset() {
  sources = [];
  answerId = null;
  render('');
  $('sources').replaceChildren();
  $('notice').textContent = '';
  $('feedback').hidden = true;
  $('why').hidden = true;
  $('thanks').hidden = true;
}

// After the check: the cleaned answer (links and images to other sites removed), or the refusal.
function showGrounding(g, text) {
  if (g.grounded) return render(g.text ?? text);
  render(g.refusal);
  $('notice').textContent = "The answer wasn't supported by your notes, so it's hidden.";
}

async function askServer(question) {
  controller = new AbortController();
  let text = '';
  let finished = false;
  try {
    const res = await fetch('/ai/answer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }), signal: controller.signal });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      status(body.error?.message ?? `Something went wrong (${res.status}).`);
      $('retry').hidden = res.status === 404 || res.status === 400;
      return;
    }
    if (!res.headers.get('content-type')?.startsWith('text/event-stream')) {
      const body = await res.json();
      answerId = body.answerId;
      if (body.reason === 'model_unavailable') {
        status('The AI is unavailable right now. These notes matched your question:');
        showSources(body.sources, body.withheld);
        $('retry').hidden = false;
      } else {
        status("Your notes don't seem to cover that.");
        showSources([], body.withheld ?? []);
        $('feedback').hidden = false; // a thumbs down here says it should have answered
      }
      return;
    }
    status('Answering…');
    let grounding = null;
    for await (const { event, data } of readEvents(res.body)) {
      if (event === 'token') {
        text += data.text;
        render(text);
      } else if (event === 'sources') {
        sources = data.sources;
        showSources(data.sources, data.withheld);
      } else if (event === 'grounding') {
        grounding = data;
      } else if (event === 'done') {
        answerId = data.answerId;
        finished = true;
        const notes = [];
        if (data.fallback.length) notes.push(`Answered by ${data.model}, after ${data.fallback.map((f) => f.name).join(', ')} failed.`);
        if (/^(length|max_tokens)$/i.test(data.finishReason)) notes.push('The answer was cut short.');
        status(notes.join(' '));
        showGrounding(grounding ?? { grounded: true }, text);
        $('feedback').hidden = false;
      } else if (event === 'error') {
        status(`The answer stopped: ${data.message}. What arrived is kept, but it wasn't checked against your notes.`);
        $('retry').hidden = false;
      }
    }
    if (!finished && $('retry').hidden) { // the stream ended with no done event and no error event
      status("The connection closed before the answer was finished. What arrived is kept, but it wasn't checked against your notes.");
      $('retry').hidden = false;
    }
  } catch (err) {
    if (controller.signal.aborted) {
      status(text ? "Stopped. The answer so far is kept, but it wasn't checked against your notes." : 'Stopped.');
      render(text ? `${text.trimEnd()} …` : '');
    } else {
      status("The connection was lost. What arrived is kept, but it wasn't checked against your notes.");
    }
    $('retry').hidden = false;
  }
}

// On the device: the server chooses and screens the sources, Gemini Nano writes the answer, and the
// server checks it against those sources. Anything that fails falls back to the server.
async function askDevice(question) {
  controller = new AbortController();
  const res = await fetch('/ai/sources', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question }), signal: controller.signal });
  if (!res.ok) throw new Error(`sources: ${res.status}`);
  const found = await res.json();
  answerId = found.answerId;
  if (!found.prompt) {
    status("Your notes don't seem to cover that.");
    showSources([], found.withheld);
    $('feedback').hidden = false; // as on the server's path: a thumbs down says it should have answered
    return;
  }
  sources = found.sources;
  showSources(found.sources, found.withheld);
  status('Answering on this device…');
  const session = await globalThis.LanguageModel.create({ initialPrompts: [{ role: 'system', content: found.prompt.system }], signal: controller.signal });
  let text = '';
  try {
    for await (const chunk of session.promptStreaming(found.prompt.messages[0].content, { signal: controller.signal })) {
      text += chunk;
      render(text);
    }
  } finally {
    session.destroy();
  }
  const check = await fetch(`/ai/answers/${answerId}/device`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ answer: text }) });
  const g = await check.json();
  if (!check.ok) throw new Error(g.error?.message ?? 'check failed');
  sources = g.sources;
  showSources(g.sources);
  showGrounding(g, text);
  status('Answered on this device.');
  $('feedback').hidden = false;
}

async function ask(question) {
  lastQuestion = question;
  reset();
  busy(true);
  try {
    if (engine === 'device') {
      try {
        await askDevice(question);
        return;
      } catch (err) {
        if (controller?.signal.aborted) {
          status('Stopped.');
          $('retry').hidden = false;
          return;
        }
        reset();
        status('Answering on the server instead…');
      }
    }
    await askServer(question);
  } finally {
    busy(false);
  }
}

async function rate(body) {
  const res = await fetch(`/ai/answers/${answerId}/feedback`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  $('thanks').hidden = !res?.ok;
  if (!res?.ok) status("Your rating wasn't saved. Try again.");
}

$('ask').addEventListener('submit', (e) => {
  e.preventDefault();
  ask(new FormData(e.target).get('question'));
});
$('stop').addEventListener('click', () => controller?.abort());
$('retry').addEventListener('click', () => ask(lastQuestion));
$('feedback').addEventListener('click', (e) => {
  const { rating, reason } = e.target.dataset;
  if (rating === 'up') rate({ rating: 'up' });
  if (rating === 'down') $('why').hidden = false;
  if (reason) rate({ rating: 'down', reason });
});
engine = await chooseEngine();
document.documentElement.dataset.engine = engine;
