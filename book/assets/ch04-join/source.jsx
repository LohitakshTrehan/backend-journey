const NOTES = [{ id: 'n1', title: 'Plan launch' }, { id: 'n2', title: 'Buy milk' }];
const LINKS = [{ note: 'n1', tag: 't1' }, { note: 'n1', tag: 't2' }];
const TAGS = [{ id: 't1', name: 'work' }, { id: 't2', name: 'urgent' }];
const joined = left => NOTES.flatMap(n => { const l = LINKS.filter(k => k.note === n.id); if (l.length === 0) return left ? [{ title: n.title, name: 'NULL', note: n.id, tag: '' }] : []; return l.flatMap(k => TAGS.filter(t => t.id === k.tag).map(t => ({ title: n.title, name: t.name, note: n.id, tag: t.id }))); });
export default () => {
const [left, setLeft] = useState(true);
const [pick, setPick] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const rows = joined(left), row = pick > 0 ? rows.at(pick - 1) : undefined;
const a = 24, b = 296, c = 548, y0 = 88, rh = 32;
const Y = i => y0 + 28 + i * rh;
const lit = (note, tag) => row && row.note === note && (tag === undefined || row.tag === tag);
const frame = (x, w, n) => <g><rect x={x} y={y0} width={w} height={28 + n * rh} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><path d={`M${x} ${y0 + 28}h${w}`} stroke={edge} strokeWidth='1.25' fill='none'/></g>;
const hl = (x, y, w, on) => on ? <rect x={x + 2} y={y + 2} width={w - 4} height={rh - 4} rx='6' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/> : null;
const tie = (x1, i, x2, j, on) => <path d={`M${x1} ${Y(i) + rh / 2}C${x1 + 30} ${Y(i) + rh / 2} ${x2 - 30} ${Y(j) + rh / 2} ${x2 - 1} ${Y(j) + rh / 2}`} fill='none' stroke={on ? accent : line} strokeWidth={on ? 3 : 1.5} opacity={row && !on ? 0.3 : 1}/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const ry = 248;
return <div>
<svg viewBox='0 0 760 386' role='img' aria-label='A join makes one row for each matching pair, so a note can appear twice' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A join makes one row for each matching pair, so a note can appear twice</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The lines join rows whose ids match. The ids are short stand-ins.</text>
<g data-claude-anchor='table-notes'>{frame(a, 188, 2)}{hl(a, Y(0), 188, lit('n1'))}{hl(a, Y(1), 188, lit('n2'))}
<text data-claude-text-id='notes' x={a} y='80' fontWeight='600' fill={ink}>notes</text><text data-claude-text-id='n-id' x={a + 14} y={y0 + 19} fontSize='12' fill={quiet}>id</text><text data-claude-text-id='n-title' x={a + 56} y={y0 + 19} fontSize='12' fill={quiet}>title</text>
<text data-claude-text-id='n1' x={a + 14} y={Y(0) + 21} fill={ink}>n1</text><text data-claude-text-id='n1-title' x={a + 56} y={Y(0) + 21} fill={ink}>Plan launch</text><text data-claude-text-id='n2' x={a + 14} y={Y(1) + 21} fill={ink}>n2</text><text data-claude-text-id='n2-title' x={a + 56} y={Y(1) + 21} fill={ink}>Buy milk</text></g>
<g data-claude-anchor='table-links'>{frame(b, 168, 2)}{hl(b, Y(0), 168, lit('n1', 't1'))}{hl(b, Y(1), 168, lit('n1', 't2'))}
<text data-claude-text-id='links' x={b} y='80' fontWeight='600' fill={ink}>note_tags</text><text data-claude-text-id='l-note' x={b + 14} y={y0 + 19} fontSize='12' fill={quiet}>note_id</text><text data-claude-text-id='l-tag' x={b + 154} y={y0 + 19} textAnchor='end' fontSize='12' fill={quiet}>tag_id</text>
<text data-claude-text-id='l1n' x={b + 14} y={Y(0) + 21} fill={ink}>n1</text><text data-claude-text-id='l1t' x={b + 154} y={Y(0) + 21} textAnchor='end' fill={ink}>t1</text><text data-claude-text-id='l2n' x={b + 14} y={Y(1) + 21} fill={ink}>n1</text><text data-claude-text-id='l2t' x={b + 154} y={Y(1) + 21} textAnchor='end' fill={ink}>t2</text></g>
<g data-claude-anchor='table-tags'>{frame(c, 188, 2)}{hl(c, Y(0), 188, lit('n1', 't1'))}{hl(c, Y(1), 188, lit('n1', 't2'))}
<text data-claude-text-id='tags' x={c} y='80' fontWeight='600' fill={ink}>tags</text><text data-claude-text-id='t-id' x={c + 14} y={y0 + 19} fontSize='12' fill={quiet}>id</text><text data-claude-text-id='t-name' x={c + 56} y={y0 + 19} fontSize='12' fill={quiet}>name</text>
<text data-claude-text-id='t1' x={c + 14} y={Y(0) + 21} fill={ink}>t1</text><text data-claude-text-id='t1-name' x={c + 56} y={Y(0) + 21} fill={ink}>work</text><text data-claude-text-id='t2' x={c + 14} y={Y(1) + 21} fill={ink}>t2</text><text data-claude-text-id='t2-name' x={c + 56} y={Y(1) + 21} fill={ink}>urgent</text></g>
<g data-claude-anchor='matches'>{tie(a + 188, 0, b, 0, lit('n1', 't1'))}{tie(a + 188, 0, b, 1, lit('n1', 't2'))}{tie(b + 168, 0, c, 0, lit('n1', 't1'))}{tie(b + 168, 1, c, 1, lit('n1', 't2'))}</g>
<text data-claude-text-id='no-match' x={a} y='200' fontSize='12' fill={quiet}>No line leaves Buy milk.</text>
<g data-claude-anchor='result'><text data-claude-text-id='result' x='200' y={ry - 8} fontWeight='600' fill={ink}>The result</text>
<rect x='200' y={ry} width='360' height={28 + 3 * rh} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><path d={`M200 ${ry + 28}h360`} stroke={edge} strokeWidth='1.25' fill='none'/>
<text data-claude-text-id='r-title' x='248' y={ry + 19} fontSize='12' fill={quiet}>title</text><text data-claude-text-id='r-name' x='424' y={ry + 19} fontSize='12' fill={quiet}>name</text>
{rows.map((r, i) => <g key={`${r.note}${r.tag}`}>{pick === i + 1 && <rect x='202' y={ry + 30 + i * rh} width='356' height={rh - 4} rx='6' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>}<text x='216' y={ry + 49 + i * rh} fontSize='12' fill={quiet}>{i + 1}</text><text x='248' y={ry + 49 + i * rh} fill={ink}>{r.title}</text><text x='424' y={ry + 49 + i * rh} fill={r.name === 'NULL' ? quiet : ink}>{r.name}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={left} style={btn(left)} onClick={() => { setLeft(true); setPick(0); }}>LEFT JOIN</button>
<button type='button' aria-pressed={!left} style={btn(!left)} onClick={() => { setLeft(false); setPick(0); }}>JOIN</button>
<span style={{ marginLeft: 12 }}>Where row</span>
{rows.map((r, i) => <button key={i} type='button' aria-pressed={pick === i + 1} style={btn(pick === i + 1)} onClick={() => setPick(p => p === i + 1 ? 0 : i + 1)}>{i + 1}</button>)}
<span>comes from</span></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!row && left && <span data-claude-text-id='say-left'>Two lines leave Plan launch, so it appears twice. No line leaves Buy milk, and LEFT JOIN keeps it anyway, with NULL for the missing name.</span>}
{!row && !left && <span data-claude-text-id='say-inner'>A plain JOIN keeps only rows that match on both sides, so Buy milk is gone.</span>}
{row && row.tag === 't1' && <span data-claude-text-id='say-t1'>Plan launch, through its first link, to work.</span>}
{row && row.tag === 't2' && <span data-claude-text-id='say-t2'>The same note again, through its second link, to urgent.</span>}
{row && row.tag === '' && <span data-claude-text-id='say-null'>Buy milk has no link to follow, so nothing fills the name.</span>}
</div>
</div>
</div>;
};
