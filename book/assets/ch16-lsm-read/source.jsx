const FULL = 4;
const sorted = rows => [...rows].sort((a, b) => a < b ? -1 : 1);
const put = (s, r) => { const mem = [...s.mem, r]; return mem.length < FULL ? { ...s, mem, last: 'put', row: r } : { ...s, mem: [], made: s.made + 1, tables: [{ id: s.made + 1, rows: sorted(mem) }, ...s.tables], last: 'flush', row: r }; };
const compact = s => { const newest = new Map(); [...s.tables].reverse().forEach(t => t.rows.forEach(r => newest.set(r.at(0), r))); return { ...s, made: s.made + 1, tables: [{ id: s.made + 1, rows: sorted([...newest.values()]) }], last: 'compact' }; };
const has = (rows, key) => rows.find(r => r.at(0) === key);
const get = (s, key) => { let found = has(s.mem, key), read = 0, skipped = 0; const tables = s.tables.map(t => { if (found) return { ...t, say: 'unreached' }; const hit = has(t.rows, key); if (!hit) { skipped += 1; return { ...t, say: 'skipped' }; } read += 1; found = hit; return { ...t, say: 'read' }; }); return { tables, found, read, skipped, inMemory: Boolean(has(s.mem, key)) }; };
const opening = () => ['d1', 'b1', 'h1', 'f1', 'd2', 'a1', 'k1', 'c1', 'h2', 'e1'].reduce(put, { mem: [], tables: [], made: 0, last: 'get', row: '' });
const COMING = ['c2', 'f2', 'b2', 'k2'];
export default () => {
const [s, setS] = useState(() => ({ ...opening(), last: 'get', key: 'f', puts: 0 }));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const g = get(s, s.key), Y = i => 70 + i * Math.min(99, 198 / s.tables.length);
const chips = (rows, y, mark) => rows.map((r, i) => { const x = 376 + i * 45, on = r === mark; return <g key={r}><rect x={x} y={y + 9} width='39' height='28' rx='8' fill={on ? accent : 'none'} fillOpacity='0.16' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text x={x + 19.5} y={y + 28} textAnchor='middle' fontWeight={on ? 600 : 400} fill={ink}>{r}</text></g>; });
const frame = (y, look) => <rect x='24' y={y} width='712' height='46' rx='8' fill={look === 'hit' ? accent : look === 'skipped' ? tint : 'none'} fillOpacity={look === 'hit' ? 0.06 : 1} stroke={look === 'hit' ? accent : edge} strokeWidth={look === 'hit' ? 2 : 1.25}/>;
const down = i => <path key={i} d={`M82 ${Y(i) + 46}V${Y(i + 1) - 3}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#lsm-arrow)'/>;
const asked = g.tables.filter(t => t.say !== 'unreached').length, noPut = s.puts === COMING.length, noMerge = s.tables.length < 2;
const btn = (off, on) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, margin: on ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const ask = key => setS(o => ({ ...o, key, last: 'get' }));
return <div>
<svg viewBox='0 0 760 338' role='img' aria-label='A read stops at the first place that has the key' fontSize='13'>
<defs><marker id='lsm-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A read stops at the first place that has the key</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Newest at the top. d2 is the second value of d. This memtable is written out at four keys.</text>
<g data-claude-anchor='memtable'>{frame(Y(0), g.inMemory ? 'hit' : '')}<text data-claude-text-id='mem-name' x='40' y={Y(0) + 20} fontWeight='600' fill={ink}>Memtable</text><text data-claude-text-id='mem-where' x='40' y={Y(0) + 37} fontSize='12' fill={quiet}>in memory</text>
<text x='164' y={Y(0) + 28} fontWeight={g.inMemory ? 600 : 400} fill={ink}>{g.inMemory ? `${g.found} is here: stop` : `${s.key} is not here`}</text>{chips(sorted(s.mem), Y(0), g.inMemory ? g.found : '')}{s.mem.length === 0 && <text data-claude-text-id='mem-empty' x='376' y={Y(0) + 28} fill={quiet}>empty</text>}
<text x='724' y={Y(0) + 28} textAnchor='end' fontSize='12' fill={quiet}>{`its log, on disk: ${s.mem.length > 0 ? s.mem.join(' ') : 'empty'}`}</text></g>
{g.tables.map((t, i) => { const y = Y(i + 1); return <g key={t.id} data-claude-anchor={`table-${t.id}`} opacity={t.say === 'unreached' ? 0.6 : 1}>{frame(y, t.say === 'read' ? 'hit' : t.say)}<text x='40' y={y + 20} fontWeight='600' fill={ink}>{`Table ${t.id}`}</text><text x='40' y={y + 37} fontSize='12' fill={quiet}>on disk</text><text x='164' y={y + 20} fill={ink}>{t.say === 'read' ? 'its filter: probably here' : t.say === 'skipped' ? 'its filter: not here' : 'not asked'}</text>{t.say !== 'unreached' && <text x='164' y={y + 37} fontSize={t.say === 'read' ? 13 : 12} fontWeight={t.say === 'read' ? 600 : 400} fill={t.say === 'read' ? ink : quiet}>{t.say === 'read' ? `read it, ${g.found} is here: stop` : 'skipped: the file isn\'t read'}</text>}{chips(t.rows, y, t.say === 'read' ? g.found : '')}</g>; })}
<g data-claude-anchor='path'>{Array.from({ length: asked }, (_, i) => down(i))}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Get ${s.key}: ${g.found ?? 'not found'}. ${g.read} file${g.read === 1 ? '' : 's'} read, ${g.skipped} skipped.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={s.key === 'd'} style={btn(false, s.key === 'd')} onClick={() => ask('d')}>Get d</button>
<button type='button' aria-pressed={s.key === 'f'} style={btn(false, s.key === 'f')} onClick={() => ask('f')}>Get f</button>
<button type='button' aria-pressed={s.key === 'h'} style={btn(false, s.key === 'h')} onClick={() => ask('h')}>Get h</button>
<button type='button' aria-pressed={s.key === 'z'} style={btn(false, s.key === 'z')} onClick={() => ask('z')}>Get z</button>
<button type='button' disabled={noPut} style={{ ...btn(noPut, false), margin: '1px 1px 1px 17px' }} onClick={() => setS(o => ({ ...put(o, COMING.at(o.puts)), puts: o.puts + 1 }))}>Put the next key</button>
<button type='button' disabled={noMerge} style={btn(noMerge, false)} onClick={() => setS(compact)}>Compact</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'get' && g.inMemory && <span data-claude-text-id='say-memory'>The memtable is asked first, and it holds the newest value. No file is touched.</span>}
{s.last === 'get' && g.read > 0 && g.skipped > 0 && <span data-claude-text-id='say-skip'>The newest table's filter, kept in memory, said no, so its file wasn't read. The next table has the key.</span>}
{s.last === 'get' && g.read > 0 && g.skipped === 0 && s.tables.length > 1 && <span data-claude-text-id='say-first'>The first table asked has the key, so the read ends there. An older value further down is never seen.</span>}
{s.last === 'get' && g.read > 0 && s.tables.length === 1 && <span data-claude-text-id='say-only'>There's one table to ask, and it has the key.</span>}
{s.last === 'get' && !g.found && <span data-claude-text-id='say-none'>Every filter said no, so no file was read. A real filter is wrong for about 1 missing key in 100, and that costs a useless read.</span>}
{s.last === 'put' && <span>{`${s.row} went into the memtable, and onto the end of its log.`}</span>}
{s.last === 'flush' && <span>{`${s.row} was the fourth key, so the memtable was written out, sorted, as Table ${s.made}. Its log was thrown away.`}</span>}
{s.last === 'compact' && <span>{`The tables were merged into Table ${s.made}, which keeps only the newest value of each key.`}</span>}
</div>
</div>
</div>;
};
