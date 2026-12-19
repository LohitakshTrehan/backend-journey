// Reading a streamed response (Chapter 41). Models stream their answers in two text formats: Ollama
// sends one JSON object per line (NDJSON), and Gemini sends server-sent events. Both arrive as chunks of
// bytes, and a chunk can end anywhere: in the middle of a line, or in the middle of a UTF-8 character.

// Yields the lines of a stream of bytes (a fetch response's body, or any async iterable of
// Uint8Arrays), decoded as UTF-8, without their line ends. A line ends at \n, \r\n or \r, as
// server-sent events allow, and a \r\n split across two chunks is one line end, not two. A last line
// with no line end is yielded too; an empty stream yields nothing. A character split across chunks
// comes out whole: decode with { stream: true }, which keeps an unfinished character for the next
// chunk.
//
// TODO (Step 1).
export async function* readLines(body) {
  throw new Error('readLines: not written yet (Step 1)');
}

// Yields the server-sent events of a stream of bytes, as the HTML standard parses them: { event, data,
// id }. A line "field: value" sets a field (one space after the colon is dropped; a line with no colon
// is a field with an empty value); "data" lines are joined with \n; a line starting with ":" is a
// comment; a blank line ends the event. An event is dispatched only if it had a data line. event is
// "message" unless an "event" line named it; id is the last "id" seen, which carries over to later
// events, or null. Other fields, such as "retry", are ignored. An event the stream ends in the middle
// of, with no blank line after it, is dropped.
//
// TODO (Step 1).
export async function* readSse(body) {
  throw new Error('readSse: not written yet (Step 1)');
}
