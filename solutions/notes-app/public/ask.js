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
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (data !== undefined) yield { event, data: JSON.parse(data) };
    }
  }
}

$('ask').addEventListener('submit', async (e) => {
  e.preventDefault();
  controller = new AbortController();
  $('answer').textContent = '';
  $('status').textContent = 'Asking…';
  $('stop').disabled = false;
  try {
    const res = await fetch(`/notes/${encodeURIComponent($('note').value.trim())}/ask`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: $('question').value }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const { error } = await res.json();
      const wait = res.headers.get('retry-after');
      $('status').textContent = `${res.status} ${error.code}: ${error.message}${wait ? ` (try again in ${wait} s)` : ''}`;
      return;
    }
    for await (const { event, data } of events(res.body)) {
      if (event === 'token') $('answer').textContent += data.text;
      if (event === 'done') $('status').textContent = `${data.usage.inputTokens} tokens in, ${data.usage.outputTokens} out, ${data.costMicros} micro-dollars`;
      if (event === 'error') $('status').textContent = `stopped: ${data.code}`;
    }
  } catch (err) {
    $('status').textContent = err.name === 'AbortError' ? 'Stopped.' : `Failed: ${err.message}`;
  } finally {
    $('stop').disabled = true;
  }
});
$('stop').addEventListener('click', () => controller?.abort());
