// Pure pieces of the "Ask your notes" page (Chapter 47), kept apart from the DOM so they can be tested
// in Node. The page renders answers as text, never as HTML or Markdown: a model's answer is untrusted.

// Splits an answer into parts for rendering: plain text, and citations linked to their sources.
// Returns [{ text }, { cite: n, noteId, title }, ...] in order: each [n] or [n, m] becomes one part per
// number that names a source (sources[n - 1]), and a number that names none stays as plain text. Text
// parts next to each other are merged.
//
// TODO (Step 8).
export function linkCitations(answer, sources) {
  const parts = [];
  const pushText = (text) => {
    if (!text) return;
    if (parts.length && 'text' in parts.at(-1)) parts.at(-1).text += text;
    else parts.push({ text });
  };
  let at = 0;
  for (const m of answer.matchAll(/\[(\s*\d+\s*(?:,\s*\d+\s*)*)\]/g)) {
    pushText(answer.slice(at, m.index));
    for (const part of m[1].split(',')) {
      const n = Number(part.trim());
      const source = sources[n - 1];
      if (source) parts.push({ cite: n, noteId: source.noteId, title: source.title });
      else pushText(`[${n}]`);
    }
    at = m.index + m[0].length;
  }
  pushText(answer.slice(at));
  return parts;
}

// The chunks of a fetch response's body. A ReadableStream is read through its reader, which every
// browser has (not every browser can for-await a stream); anything else is iterated as it is.
async function* chunksOf(body) {
  if (typeof body.getReader !== 'function') return yield* body;
  const reader = body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    reader.releaseLock();
  }
}

// Reads server-sent events from a fetch response's body, yielding { event, data } with data parsed
// as JSON: the part of Chapter 41's readSse this page needs, small enough for the browser. Bytes are
// decoded as one stream, so a character split across chunks arrives whole, and a line end of CR LF,
// CR or LF counts once, even when its CR and LF arrive in different chunks.
export async function* readEvents(body) {
  const decoder = new TextDecoder();
  let buffer = '';
  let cr = ''; // a CR at the end of a chunk: its LF may come with the next one
  for await (const chunk of chunksOf(body)) {
    let text = cr + decoder.decode(chunk, { stream: true });
    cr = text.endsWith('\r') ? '\r' : '';
    if (cr) text = text.slice(0, -1);
    buffer += text.replace(/\r\n?/g, '\n');
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = 'message';
      const data = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      if (data.length) yield { event, data: JSON.parse(data.join('\n')) };
    }
  }
}

// Where to answer: on the device with Chrome's built-in model (Gemini Nano) when it's there and ready,
// else on the server. LanguageModel.availability() says "available", "downloadable", "downloading"
// or "unavailable"; only "available" answers now, without a download the user didn't ask for.
export async function chooseEngine(scope = globalThis) {
  try {
    if (typeof scope.LanguageModel?.availability !== 'function') return 'server';
    return (await scope.LanguageModel.availability()) === 'available' ? 'device' : 'server';
  } catch {
    return 'server';
  }
}
