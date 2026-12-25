const WRITER = [{ name: 'name', type: 'string', from: 0, size: 8 }, { name: 'title', type: 'string', from: 8, size: 8 }, { name: 'create_time', type: 'long', from: 16, size: 5 }];
const PARTS = [{ text: '0e', from: 0, size: 1 }, { text: 'notes/1', from: 1, size: 7 }, { text: '0e', from: 8, size: 1 }, { text: 'Engines', from: 9, size: 7 }, { text: '80 c8 ce b4 0d', from: 16, size: 5 }];
const READER = [{ name: 'title', type: 'string' }, { name: 'pinned', type: 'boolean' }, { name: 'name', type: 'string' }];
const UNIT = 712 / 21;
export default () => {
const [both, setBoth] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', whiteSpace: 'pre' };
const X = byte => 24 + byte * UNIT, R = i => 24 + i * 243, half = 113;
const box = (x, y, w, h, color) => <rect x={x} y={y} width={w} height={h} rx='8' fill={color === '' ? 'none' : color} fillOpacity='0.14' stroke={color === '' ? edge : color} strokeWidth={color === '' ? 1.25 : 2}/>;
const arrow = (x1, x2) => <path d={`M${x1} 208L${x2} 273`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#avro-arrow)'/>;
const said = name => both ? (name === 'title' ? 'Engines' : name === 'name' ? 'notes/1' : 'false, its default') : name === 'title' ? 'notes/1: wrong' : name === 'pinned' ? '0e isn\'t 00 or 01: invalid' : 'no value';
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 386' role='img' aria-label='The writer&#39;s schema cuts the bytes; the reader&#39;s picks by name' fontSize='13'>
<defs><marker id='avro-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The writer's schema cuts the bytes; the reader's picks by name</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One Avro record, 21 bytes. Nothing in it says where a field starts or what it's called.</text>
<g data-claude-anchor='writer' opacity={both ? 1 : 0.25}><text data-claude-text-id='h-writer' x='24' y='84' fontWeight='600' fill={ink}>The writer's schema</text>{WRITER.map(f => <g key={f.name}>{box(X(f.from) + 1, 96, f.size * UNIT - 5, 38, accent)}<text x={X(f.from + f.size / 2) - 1} y='120' textAnchor='middle' fontWeight='600' fill={ink}>{`${f.name}: ${f.type}`}</text><path d={`M${X(f.from) + 1} 144v8M${X(f.from + f.size) - 4} 144v8M${X(f.from) + 1} 148H${X(f.from + f.size) - 4}`} fill='none' stroke={line} strokeWidth='1.5'/></g>)}</g>
<g data-claude-anchor='record'>{PARTS.map(p => <g key={p.from}><rect x={X(p.from)} y='160' width={p.size * UNIT} height='38' fill={!both && p.from === 8 ? bad : !both && p.from > 8 ? tint : 'none'} fillOpacity={!both && p.from === 8 ? 0.14 : 1} stroke={edge} strokeWidth='1.25'/><text x={X(p.from + p.size / 2)} y='184' textAnchor='middle' style={mono} fill={ink}>{p.text}</text></g>)}<text data-claude-text-id='length' x='24' y='218' fontSize='12' fill={ink}>0e is a length: 7</text></g>
{both ? <g data-claude-anchor='by-name'>{arrow(X(12), R(0) + half)}{arrow(X(4), R(2) + half)}<text data-claude-text-id='skipped' x={X(18.5)} y='218' textAnchor='middle' fontSize='12' fill={ink}>skipped</text></g> : <g data-claude-anchor='in-order'>{arrow(X(4), R(0) + half)}{arrow(X(8.5), R(1) + half)}<text data-claude-text-id='rest' x={X(15)} y='218' textAnchor='middle' fontSize='12' fill={ink}>misread, or never reached</text></g>}
<g data-claude-anchor='reader'>{READER.map((f, i) => <g key={f.name}>{box(R(i), 276, 226, 58, both ? '' : bad)}<text x={R(i) + half} y='300' textAnchor='middle' fontWeight='600' fill={ink}>{`${f.name}: ${f.type}`}</text><text x={R(i) + half} y='321' textAnchor='middle' fill={ink}>{said(f.name)}</text></g>)}<text data-claude-text-id='h-reader' x='24' y='362' fontWeight='600' fill={ink}>The reader's schema</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{both ? 'title: Engines, pinned: false, name: notes/1' : 'A wrong title, then an error'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}><button type='button' aria-pressed={both} style={btn(both)} onClick={() => setBoth(true)}>With the writer's schema</button><button type='button' aria-pressed={!both} style={btn(!both)} onClick={() => setBoth(false)}>With the reader's alone</button></div>
<div style={{ minHeight: 42, marginTop: 12 }}>
{both && <span data-claude-text-id='say-both'>The writer's fields, in order, show where each value ends. The reader then takes title and name by name, skips create_time, and gives pinned its default.</span>}
{!both && <span data-claude-text-id='say-alone'>The reader takes the first string for the title. For pinned it needs 00 or 01, and finds 0e. Some libraries stop there; others guess, and fail at the next field.</span>}
</div>
</div>
</div>;
};
