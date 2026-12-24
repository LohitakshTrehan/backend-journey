// Splitting documents into chunks for retrieval (Chapter 43). A chunk is what gets embedded, indexed,
// found and quoted to the model, so its size is a trade: a small chunk matches a question closely and
// leaves room in the prompt for more of them; a large one keeps more of its context.

const WORD = /\S+/g;

// Fixed-size chunks of `size` words (a word is a run of characters other than white space, so digits
// and punctuation belong to it), each starting `size - overlap` words after the one before, so the
// last `overlap` words of one chunk are also the first of the next. A chunk's text is the original
// text from its first word's first character to its last word's last character, so the line breaks
// and spaces inside it are kept. Returns [{ text, start, end }], where start and end count words (end
// not included). The last chunk ends at the last word, and no chunk starts after the one before has
// reached the end. Text with no words gives []. Throws a RangeError, before it looks at the text, unless
// size is a whole number of at least 1, and overlap a whole number from 0 to size - 1.
//
// TODO (Step 1).
export function chunkFixed(text, { size = 200, overlap = 40 } = {}) {
  if (!Number.isInteger(size) || size < 1) throw new RangeError(`size must be a whole number of at least 1, not ${size}`);
  if (!Number.isInteger(overlap) || overlap < 0 || overlap >= size) throw new RangeError(`overlap must be a whole number from 0 to ${size - 1}, not ${overlap}`);
  const words = [...text.matchAll(WORD)].map((m) => [m.index, m.index + m[0].length]);
  const chunks = [];
  for (let start = 0; start < words.length; start += size - overlap) {
    const end = Math.min(start + size, words.length);
    chunks.push({ text: text.slice(words[start][0], words[end - 1][1]), start, end });
    if (end === words.length) break;
  }
  return chunks;
}

const FENCE = /^ {0,3}(`{3,}(?!.*`)|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

// Chunks a Markdown document by its headings. A heading is a line of 1 to 6 #, then a space or a tab,
// then its title (a closing run of # after a space isn't part of the title), outside fenced code. A
// fence is a line of three or more backticks or tildes (up to three spaces in, and with no backtick later
// on a backtick fence's line: that's inline code), closed by a line of the same character, at least as
// many, with nothing but spaces after them. FENCE matches an opening one. A section is the lines after a
// heading, up to the next heading; its path is the titles of the headings it sits under, outermost
// first, so text under "# Guide", "## Lab" and "### Step 3" has the path ['Guide', 'Lab', 'Step 3']: a
// heading of level n closes every open heading of level n or deeper. Text before the first heading has
// the path []. Heading lines aren't part of any section's text, and a section's text is trimmed; one
// with no words gives no chunk. A section of more than maxWords words is cut with chunkFixed(maxWords,
// overlap), each piece keeping the path. CRLF line ends are read as LF. Returns
// [{ path, text, index }], in the document's order, index counting from 0.
//
// TODO (Step 2).
export function chunkByHeading(markdown, { maxWords = 200, overlap = 40 } = {}) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections = [];
  const open = []; // [{ level, title }]
  let current = { path: [], lines: [] };
  let fence = null; // { char, length } while inside a fenced block
  for (const line of lines) {
    if (fence) {
      current.lines.push(line);
      const close = new RegExp(`^ {0,3}(\\${fence.char}{${fence.length},})[ \\t]*$`).exec(line);
      if (close) fence = null;
      continue;
    }
    const opening = FENCE.exec(line);
    if (opening) {
      fence = { char: opening[1][0], length: opening[1].length };
      current.lines.push(line);
      continue;
    }
    const heading = HEADING.exec(line);
    if (!heading) {
      current.lines.push(line);
      continue;
    }
    sections.push(current);
    const level = heading[1].length;
    while (open.length && open[open.length - 1].level >= level) open.pop();
    open.push({ level, title: heading[2].trim() });
    current = { path: open.map((h) => h.title), lines: [] };
  }
  sections.push(current);

  const chunks = [];
  for (const { path, lines: body } of sections) {
    const text = body.join('\n').trim();
    const words = text.match(WORD)?.length ?? 0;
    if (words === 0) continue;
    const pieces = words > maxWords ? chunkFixed(text, { size: maxWords, overlap }).map((c) => c.text) : [text];
    for (const piece of pieces) chunks.push({ path, text: piece, index: chunks.length });
  }
  return chunks;
}
