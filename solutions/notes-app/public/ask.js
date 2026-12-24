// Chapter 41: reads the ask route's server-sent events with fetch. EventSource would be simpler, but it
// can only send GET requests without a body. Stop aborts the fetch, and the server then aborts the model.
const $ = (id) => document.getElementById(id);
let controller = null;

// Yields { event, data } for each event in a fetch response's body. Enough for this route's events:
// one "event:" line and one "data:" line each.
async function* events(body) {
  let buffer = '';
  for await (const text of body.pipeThrough(new TextDecoderStream())) {
    buffer += text;
    let end;
    while ((end = buffer.indexOf('\n\n')) !== -1) {
      const lines = buffer.slice(0, end).split('\n'); // not a regex's $: it also stops at U+2028, which JSON may hold
      buffer = buffer.slice(end + 2);
      const field = (name) => lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2);
      const data = field('data');
      if (data !== undefined) yield { event: field('event') ?? 'message', data: JSON.parse(data) };
    }
  }
}

$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  controller?.abort(); // a new question stops the one before it, or their answers would mix
  const mine = new AbortController();
  controller = mine;
  $('answer').textContent = '';
  $('status').textContent = 'Asking…';
  $('stop').disabled = false;
  try {
    const res = await fetch(`/notes/${encodeURIComponent($('note').value.trim())}/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: $('question').value }),
      signal: mine.signal,
    });
    if (!res.ok) {
      const { error } = await res.json();
      const wait = res.headers.get('retry-after');
      $('status').textContent = `${res.status} ${error.code}: ${error.message}${wait ? ` (try again in ${wait} s)` : ''}`;
      return;
    }
    for await (const { event, data } of events(res.body)) {
      if (controller !== mine) return;
      if (event === 'token') $('answer').textContent += data.text;
      if (event === 'done') $('status').textContent = `${data.usage.inputTokens} tokens in, ${data.usage.outputTokens} out, ${data.costMicros} micro-dollars${/^stop$/i.test(data.finishReason) ? '' : ` (cut short: ${data.finishReason})`}`;
      if (event === 'error') $('status').textContent = `stopped: ${data.message} (${data.code})`;
    }
  } catch (err) {
    if (controller === mine) $('status').textContent = err.name === 'AbortError' ? 'Stopped.' : `Failed: ${err.message}`;
  } finally {
    if (controller === mine) $('stop').disabled = true;
  }
});
$('stop').addEventListener('click', () => controller?.abort());
