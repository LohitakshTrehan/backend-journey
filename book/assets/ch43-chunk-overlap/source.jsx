const SIZE = 200, WORDS = 450, LONG = 40;
const cut = overlap => { const out = []; let start = 0; while (true) { const end = Math.min(start + SIZE, WORDS); out.push({ start, end }); if (end === WORDS) return out; start += SIZE - overlap; } };
const holds = (c, at) => c.start <= at && at + LONG <= c.end;
const touches = (c, at) => at < c.end && at + LONG > c.start;
const places = overlap => { const chunks = cut(overlap); return Array.from({ length: WORDS - LONG + 1 }, (_, at) => at).filter(at => chunks.some(c => holds(c, at))).length; };
const stored = overlap => cut(overlap).reduce((s, c) => s + c.end - c.start, 0);
export default () => {
const [overlap, setOverlap] = useState(40);
const [at, setAt] = useState(180);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const chunks = cut(overlap), whole = chunks.map((c, i) => holds(c, at) ? i + 1 : 0).filter(i => i > 0), X = w => 24 + w * 712 / WORDS, Y = i => 164 + i * 44, ok = places(overlap);
const piece = (c, i) => { if (!touches(c, at)) return null; const full = holds(c, at), a = Math.max(c.start, at), b = Math.min(c.end, at + LONG); return <rect x={X(a)} y={Y(i)} width={X(b) - X(a)} height='28' fill={full ? accent : bad} fillOpacity={full ? 1 : 0.35} stroke={full ? accent : bad} strokeWidth='1.5'/>; };
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='With a 40-word overlap, some chunk holds all of a 40-word sentence' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>With a 40-word overlap, some chunk holds all of a 40-word sentence</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue: one sentence, whole. Red: only a part of it. Grey: words copied from the chunk before.</text>
<g data-claude-anchor='section'><text data-claude-text-id='section-name' x='24' y='84' fontWeight='600' fill={ink}>A section of 450 words</text><rect x='24' y='92' width='712' height='28' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/><rect x={X(at)} y='92' width={X(at + LONG) - X(at)} height='28' fill={accent}/></g>
<text data-claude-text-id='chunks-name' x='24' y='152' fontWeight='600' fill={ink}>Its chunks, of at most 200 words</text>
<g data-claude-anchor='chunks'>{chunks.map((c, i) => <g key={i}>{i > 0 && overlap > 0 && <rect x={X(c.start)} y={Y(i)} width={X(chunks.at(i - 1).end) - X(c.start)} height='28' rx='6' fill={tint}/>}{piece(c, i)}<rect x={X(c.start)} y={Y(i)} width={X(c.end) - X(c.start)} height='28' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/><text x={X(c.end) > 570 ? X(c.start) - 8 : X(c.end) + 8} y={Y(i) + 19} textAnchor={X(c.end) > 570 ? 'end' : 'start'} fontSize='12' fill={ink}>{`chunk ${i + 1}: words ${c.start + 1} to ${c.end}`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{whole.length > 0 ? `This sentence is whole in chunk ${whole.join(' and chunk ')}` : 'This sentence is cut: no chunk has all of it'}</div>
<div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Whole in ${ok} of the 411 places it could start; ${stored(overlap)} words stored for 450`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 28px', fontSize: 13 }}><label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}>{`Overlap: ${overlap}`}<input type='range' min='0' max='100' step='10' value={overlap} onChange={e => setOverlap(Number(e.target.value))} style={{ width: 180 }}/></label><label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', whiteSpace: 'nowrap' }}>{`Move the sentence: words ${at + 1} to ${at + LONG}`}<input type='range' min='0' max='410' step='5' value={at} onChange={e => setAt(Number(e.target.value))} style={{ width: 200 }}/></label></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{overlap === 0 && <span data-claude-text-id='say-none'>With no overlap nothing is stored twice, and every sentence that crosses a cut is split between two chunks.</span>}
{overlap > 0 && overlap < 40 && <span data-claude-text-id='say-short'>The overlap is shorter than the sentence, so in some places near a cut it still doesn't fit whole into either chunk.</span>}
{overlap === 40 && <span data-claude-text-id='say-forty'>The next chunk starts 40 words before a cut, so a sentence that crosses the cut fits whole into it, wherever it lies.</span>}
{overlap > 40 && <span data-claude-text-id='say-long'>40 was already enough for this sentence. A longer overlap would keep longer sentences whole, and it stores more words twice.</span>}
</div>
</div>
</div>;
};
