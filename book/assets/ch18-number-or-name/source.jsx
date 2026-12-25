const OLD = { name: 'title', number: 2, value: 'Engines' };
const CHANGES = [
  { label: 'No change', name: 'title', number: 2 },
  { label: 'Rename', name: 'headline', number: 2 },
  { label: 'Renumber', name: 'title', number: 7 },
  { label: 'Reuse the number', name: 'color', number: 2 },
];
const readBinary = now => ({ found: now.number === OLD.number, right: now.number === OLD.number && now.name !== 'color' });
const readJson = now => ({ found: now.name === OLD.name, right: now.name === OLD.name });
const verdict = now => { const b = readBinary(now).right, j = readJson(now).right; return b && j ? 'Safe for binary and for JSON' : b ? 'Safe for binary, breaks JSON' : j ? 'Safe for JSON, breaks binary' : 'Breaks both, and binary reads a wrong value'; };
export default () => {
const [pick, setPick] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', whiteSpace: 'pre' };
const now = CHANGES.at(pick), b = readBinary(now), j = readJson(now);
const plain = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>;
const mark = (x, y, w, h, color) => <rect x={x} y={y} width={w} height={h} rx={h > 40 ? 8 : 5} fill={color} fillOpacity='0.14' stroke={color} strokeWidth='2'/>;
const chip = (y, found, yes, no) => <g>{mark(308, y, 168, 28, found ? accent : bad)}<text x='392' y={y + 19} textAnchor='middle' fill={ink}>{found ? yes : no}</text></g>;
const arrow = (x1, x2, y) => <path d={`M${x1} ${y}H${x2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#lookup-arrow)'/>;
const got = (y, right, first, second) => <g>{right ? plain(528, y, 208, 80) : mark(528, y, 208, 80, bad)}<text x='544' y={y + 35} fontWeight='600' fill={ink}>{first}</text><text x='544' y={y + 56} fontSize='12' fill={ink}>{second}</text></g>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 312' role='img' aria-label='Binary finds a field by its number, JSON by its name' fontSize='13'>
<defs><marker id='lookup-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Binary finds a field by its number, JSON by its name</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>What an old client sent, read by code with a new schema. Blue is what the reader goes by.</text>
<g fontWeight='600'><text data-claude-text-id='h-old' x='24' y='84' fill={ink}>What the old client sent</text><text data-claude-text-id='h-new' x='296' y='84' fill={ink}>The new schema</text><text data-claude-text-id='h-got' x='528' y='84' fill={ink}>What the new code reads</text></g>
<g data-claude-anchor='old-binary'>{plain(24, 96, 232, 80)}{mark(38, 124, 26, 22, accent)}<text data-claude-text-id='k-bin' x='40' y='115' fontSize='12' fill={quiet}>binary</text><text data-claude-text-id='byte-tag' x='51' y='139' textAnchor='middle' fontSize='12' style={mono} fill={ink}>12</text><text data-claude-text-id='bytes' x='72' y='139' fontSize='12' style={mono} fill={ink}>07 45 6e 67 69 6e 65 73</text><text data-claude-text-id='bytes-say' x='40' y='165' fontSize='12' fill={ink}>12 means field 2</text></g>
<g data-claude-anchor='old-json'>{plain(24, 208, 232, 80)}{mark(52, 236, 58, 22, accent)}<text data-claude-text-id='k-json' x='40' y='227' fontSize='12' fill={quiet}>JSON</text><text data-claude-anchor='json' x='40' y='251' fontSize='12' style={mono} fill={ink}>{'{'}</text><text data-claude-text-id='json-key' x='81' y='251' textAnchor='middle' fontSize='12' style={mono} fill={ink}>"title"</text><text x='114' y='251' fontSize='12' style={mono} fill={ink}>{': "Engines"}'}</text><text data-claude-text-id='json-say' x='40' y='277' fontSize='12' fill={ink}>the key is the name</text></g>
<g data-claude-anchor='schema'>{plain(296, 96, 192, 192)}<text data-claude-text-id='was' x='392' y='184' textAnchor='middle' fontSize='12' fill={quiet}>before: string title = 2;</text><text x='392' y='207' textAnchor='middle' fontWeight='600' style={mono} fill={ink}>{`string ${now.name} = ${now.number};`}</text>{chip(122, b.found, `number ${OLD.number}: found`, `number ${OLD.number}: not found`)}{chip(234, j.found, `name ${OLD.name}: found`, `name ${OLD.name}: not found`)}</g>
<g data-claude-anchor='lookups'>{arrow(258, 304, 136)}{arrow(258, 304, 248)}{arrow(490, 525, 136)}{arrow(490, 525, 248)}</g>
<g data-claude-anchor='binary-result'>{got(96, b.right, b.found ? `${now.name}: ${OLD.value}` : `${now.name}: empty`, b.right ? 'the old title, in its place' : b.found ? 'a wrong value, and no error' : 'field 2 is skipped')}</g>
<g data-claude-anchor='json-result'>{got(208, j.right, j.found ? `${now.name}: ${OLD.value}` : 'the title is lost', j.found ? 'the old title, in its place' : 'an error, or the key is dropped')}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{verdict(now)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>{CHANGES.map((c, i) => <button key={c.label} type='button' aria-pressed={i === pick} style={btn(i === pick)} onClick={() => setPick(i)}>{c.label}</button>)}</div>
<div style={{ minHeight: 42, marginTop: 12 }}>
{pick === 0 && <span data-claude-text-id='say-same'>The binary reader looks for number 2, the JSON reader for the key title. Both find it.</span>}
{pick === 1 && <span data-claude-text-id='say-rename'>The bytes never held the name, so the binary reader can't notice. In JSON, the key is the name.</span>}
{pick === 2 && <span data-claude-text-id='say-renumber'>The key is still title, so the JSON reader can't notice. The bytes say field 2, and no field has that number now.</span>}
{pick === 3 && <span data-claude-text-id='say-reuse'>The bytes say field 2, so the old title arrives as a color. JSON fails only because title was deleted: it never sees the number.</span>}
</div>
</div>
</div>;
};
