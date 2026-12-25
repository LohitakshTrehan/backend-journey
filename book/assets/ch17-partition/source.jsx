const ROWS = [
  { tag: 'db', at: '12:04', id: 'n5', title: 'five' },
  { tag: 'db', at: '12:03', id: 'n2', title: 'two' },
  { tag: 'db', at: '12:03', id: 'n4', title: 'four' },
  { tag: 'db', at: '12:01', id: 'n1', title: 'one' },
  { tag: 'ops', at: '12:03', id: 'n2', title: 'two' },
  { tag: 'ops', at: '12:02', id: 'n3', title: 'three' },
];
const ASKS = [
  { name: 'Newest 2 tagged db', where: { tag: 'db' }, limit: 2 },
  { name: 'Newest 2 tagged ops', where: { tag: 'ops' }, limit: 2 },
  { name: 'Made at 12:03', where: { at: '12:03' }, limit: 0 },
  { name: 'Titled four', where: { title: 'four' }, limit: 0 },
];
const COLUMN = { tag: 'tag', at: 'created', title: 'title' };
const fits = (row, where) => Object.entries(where).every(([k, v]) => Object.entries(row).some(([a, b]) => a === k && b === v));
const run = ask => {
  const wanted = ROWS.filter(r => fits(r, ask.where)), tag = ask.where.tag ?? '';
  return tag === '' ? { tag, read: [], wanted } : { tag, read: wanted.slice(0, ask.limit), wanted: [] };
};
const condition = ask => Object.entries(ask.where).map(([k, v]) => `${valueOfKey(k, Object.keys(COLUMN), Object.values(COLUMN))} = ${k === 'at' ? v : `'${v}'`}`).join('');
export default () => {
const [pick, setPick] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const ask = ASKS.at(pick), got = run(ask), refused = got.tag === '';
const box = (tag, x, n) => { const rows = ROWS.filter(r => r.tag === tag), asked = got.tag === tag; return <g key={tag} data-claude-anchor={`partition-${tag}`}><rect x={x} y='154' width='344' height='202' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x={x + 16} y='178' fontWeight='600' fill={ink}>{`tag = '${tag}'`}</text><text x={x + 328} y='178' textAnchor='end' fontSize='12' fill={quiet}>{`machine ${n}${refused ? '' : asked ? ': asked' : ': not asked'}`}</text><g fontSize='12'><text x={x + 28} y='201' fill={quiet}>created</text><text x={x + 108} y='201' fill={quiet}>id</text><text x={x + 164} y='201' fill={quiet}>title</text></g>{rows.map((r, i) => { const read = got.read.includes(r), want = got.wanted.includes(r), y = 209 + i * 35; return <g key={r.id}><rect x={x + 12} y={y} width='320' height='30' rx='6' fill={read ? accent : 'none'} fillOpacity='0.14' stroke={read ? accent : want ? line : 'none'} strokeWidth={read ? 2 : 1.5} strokeDasharray={want ? '4 4' : 'none'}/><text x={x + 28} y={y + 20} fill={ink}>{r.at}</text><text x={x + 108} y={y + 20} fill={ink}>{r.id}</text><text x={x + 164} y={y + 20} fill={ink}>{r.title}</text><text x={x + 320} y={y + 20} textAnchor='end' fontSize='12' fontWeight='600' fill={ink}>{read ? 'read' : want ? 'wanted' : ''}</text></g>; })}</g>; };
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const n = got.wanted.length;
return <div>
<svg viewBox='0 0 760 380' role='img' aria-label='Name the partition, and the answer is the top of one list' fontSize='13'>
<defs><marker id='part-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Name the partition, and the answer is the top of one list</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One partition per tag, newest first, here each on its own machine. Blue rows are the ones read.</text>
<g data-claude-anchor='query'><rect x='24' y='68' width='712' height='38' rx='8' fill={refused ? bad : 'none'} fillOpacity='0.12' stroke={refused ? bad : edge} strokeWidth={refused ? 2 : 1.25}/><text x='40' y='92' style={mono} fill={ink}>SELECT * FROM notes_by_tag WHERE <tspan fontWeight='600'>{condition(ask)}</tspan>{ask.limit > 0 ? ` LIMIT ${ask.limit}` : ''}</text>{refused && <text x='720' y='92' textAnchor='end' fontWeight='600' fill={ink}>refused</text>}</g>
{!refused && <path d={`M${got.tag === 'db' ? 196 : 564} 106V152`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#part-arrow)'/>}
{!refused && <text x={got.tag === 'db' ? 208 : 576} y='134' fontSize='12' fill={quiet}>the tag says where</text>}
{refused && <text data-claude-text-id='nowhere' x='380' y='134' textAnchor='middle' fontSize='12' fill={quiet}>no tag, so any partition could hold the answer</text>}
{box('db', 24, 1)}{box('ops', 392, 2)}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{refused ? 'Refused: the query names no partition' : `1 partition asked, ${got.read.length} rows read, nothing to sort`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>{ASKS.map((a, i) => <button key={a.name} type='button' aria-pressed={i === pick} style={btn(i === pick)} onClick={() => setPick(i)}>{a.name}</button>)}</div>
<div style={{ minHeight: 42, marginTop: 12 }}>
{!refused && <span data-claude-text-id='say-named'>One tag's rows sit together, newest first. The query starts at the top and stops after two.</span>}
{refused && ask.where.at !== undefined && <span data-claude-text-id='say-time'>The created column is in the key, but it only sorts the rows inside a partition. With ALLOW FILTERING, Cassandra would look for 12:03 in every partition, on every machine.</span>}
{refused && ask.where.at === undefined && <span data-claude-text-id='say-title'>The title isn't in the key. </span>}
{refused && ask.where.at === undefined && <span>{`With ALLOW FILTERING, Cassandra would read all ${ROWS.length} rows to find ${n}.`}</span>}
</div>
</div>
</div>;
};
function valueOfKey(k, keys, values) { const i = keys.indexOf(`${k}`); return i < 0 ? undefined : values.at(i); }
