const LOST = String.fromCharCode(65533);
const BYTES = [104, 195, 169, 108, 108, 111, 32, 119, 195, 182, 114, 108, 100, 32, 240, 159, 154, 128];
const TEXT = [{ s: 'h', n: 1 }, { s: 'é', n: 2 }, { s: 'l', n: 1 }, { s: 'l', n: 1 }, { s: 'o', n: 1 }, { s: '·', n: 1 }, { s: 'w', n: 1 }, { s: 'ö', n: 2 }, { s: 'r', n: 1 }, { s: 'l', n: 1 }, { s: 'd', n: 1 }, { s: '·', n: 1 }, { s: '🚀', n: 4 }].reduce((out, c) => [...out, { ...c, from: out.length === 0 ? 0 : out.at(-1).from + out.at(-1).n }], []);
const chunkOf = (i, size) => Math.floor(i / size) + 1;
const isCut = (c, size) => chunkOf(c.from, size) !== chunkOf(c.from + c.n - 1, size);
const alone = (c, size) => { if (!isCut(c, size)) return [{ s: c.s, from: c.from, n: c.n, bad: false }]; const head = Math.min(size - c.from % size, c.n); return [{ s: LOST, from: c.from, n: head, bad: true }, ...Array.from({ length: c.n - head }, (_, i) => ({ s: LOST, from: c.from + head + i, n: 1, bad: true }))]; };
const hex = b => b.toString(16).padStart(2, '0');
export default () => {
const [size, setSize] = useState(3);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const C = 39.5, X = i => 24 + i * C, cut = TEXT.filter(c => isCut(c, size)), ends = Array.from({ length: Math.ceil(BYTES.length / size) - 1 }, (_, i) => (i + 1) * size), chunks = Array.from({ length: ends.length + 1 }, (_, i) => ({ from: i * size, to: Math.min(BYTES.length, (i + 1) * size) }));
const box = (c, y, h, tone, key) => <g key={key}><rect x={X(c.from) + 2} y={y} width={c.n * C - 4} height={h} rx='6' fill={tone || 'none'} fillOpacity='0.12' stroke={tone || edge} strokeWidth={tone ? 2 : 1.25}/><text x={X(c.from) + c.n * C / 2} y={y + h / 2 + 5} textAnchor='middle' fontSize='15' fill={ink}>{c.s}</text></g>;
const walls = (y1, y2, skip) => ends.filter(e => !skip || !cut.some(c => e > c.from && e < c.from + c.n)).map(e => <path key={e} d={`M${X(e)} ${y1}V${y2}`} stroke={ink} strokeWidth='3'/>);
const names = cut.map(c => c.s);
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='The network cuts bytes, not characters' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The network cuts bytes, not characters</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each cell is one byte. A thick line is the end of a chunk, and a dot is a space.</text>
<g data-claude-anchor='sent'><text data-claude-text-id='sent' x='24' y='84' fontWeight='600' fill={ink}>What was sent: the characters, and their bytes in UTF-8</text>{TEXT.map((c, i) => box(c, 96, 30, '', i))}{BYTES.map((b, i) => <text key={i} x={X(i) + C / 2} y='145' textAnchor='middle' fill={quiet}>{hex(b)}</text>)}{walls(129, 153, false)}{chunks.map((c, i) => <text key={i} x={(X(c.from) + X(c.to)) / 2} y='170' textAnchor='middle' fontSize='12' fill={quiet}>{size > 2 ? `chunk ${i + 1}` : `${i + 1}`}</text>)}</g>
<g data-claude-anchor='alone'><text data-claude-text-id='alone' x='24' y='204' fontWeight='600' fill={ink}>Each chunk decoded alone</text>{TEXT.flatMap(c => alone(c, size)).map((c, i) => box(c, 216, 30, c.bad ? bad : '', i))}{walls(212, 250, false)}{cut.map(c => <text key={c.from} x={X(c.from) + c.n * C / 2} y='264' textAnchor='middle' fontSize='12' fill={ink}>cut</text>)}</g>
<g data-claude-anchor='together'><text data-claude-text-id='together' x='24' y='290' fontWeight='600' fill={ink}>One decoder for the whole stream, which keeps unfinished bytes</text>{TEXT.map((c, i) => box(c, 302, 30, isCut(c, size) ? accent : '', i))}{walls(298, 336, true)}{cut.map(c => <text key={c.from} x={X(c.from) + c.n * C / 2} y='350' textAnchor='middle' fontSize='12' fill={ink}>{`kept until chunk ${chunkOf(c.from + c.n - 1, size)}`}</text>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{cut.length === 0 ? 'No character was cut, by luck' : cut.length === 1 ? `1 character cut: ${names.at(0)}` : `${cut.length} characters cut: ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Chunk size: ${size} ${size === 1 ? 'byte' : 'bytes'}`}<input type='range' min='1' max='9' step='1' value={size} onChange={e => setSize(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{cut.length === 0 ? <span data-claude-text-id='say-none'>Every cut fell between two characters, so both ways give the same text. A test that sends chunks like these passes, and the bug stays.</span> : <span data-claude-text-id='say-cut'>Part of a character means nothing alone, so it becomes a replacement character, or several. Kept until the rest arrives, it comes out whole.</span>}</div>
</div>
</div>;
};
