const SHARDS = [{ name: 's0', id: '001', tags: ['go'] }, { name: 's1', id: '004', tags: ['go'] }, { name: 's2', id: '003', tags: ['css', 'go'] }, { name: 's3', id: '005', tags: ['go'] }];
const HOMES = [{ tag: 'css', shard: 's3' }, { tag: 'go', shard: 's1' }];
const rowsOn = (index, s) => index === 'local' ? s.tags.map(tag => ({ tag, ids: [s.id] })) : HOMES.filter(h => h.shard === s.name).map(h => ({ tag: h.tag, ids: SHARDS.filter(o => o.tags.includes(h.tag)).map(o => o.id).sort() }));
const used = (index, act, tag) => act === 'find' ? tag === 'go' : SHARDS.at(2).tags.includes(tag);
const part = (index, act, s) => ({ note: act === 'save' && s.id === '003', rows: act === 'save' && index === 'local' && s.id !== '003' ? [] : rowsOn(index, s).filter(r => used(index, act, r.tag)).map(r => r.tag) });
const taking = (index, act) => SHARDS.filter(s => { const p = part(index, act, s); return p.note || p.rows.length > 0; }).map(s => s.name);
export default () => {
const [index, setIndex] = useState('local');
const [act, setAct] = useState('find');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const busy = taking(index, act), find = act === 'find', local = index === 'local', X = i => 24 + i * 182, W = 166;
const shard = (s, i) => { const on = busy.includes(s.name), p = part(index, act, s), rows = rowsOn(index, s); return <g key={s.name}><rect x={X(i)} y='150' width={W} height='132' rx='8' fill={on ? accent : 'none'} fillOpacity='0.12' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text x={X(i) + 14} y='173' fontWeight='600' fill={ink}>{s.name}</text><text x={X(i) + 14} y='198' fontWeight={p.note ? 600 : 400} fill={p.note ? ink : quiet}>{`note-${s.id}: ${s.tags.join(', ')}`}</text><path d={`M${X(i) + 14} 210H${X(i) + W - 14}`} stroke={edge}/><text x={X(i) + 14} y='228' fontSize='12' fill={quiet}>{rows.length > 0 ? 'index' : 'index: no tag lives here'}</text>{rows.map((r, k) => { const hot = p.rows.includes(r.tag); return <text key={r.tag} x={X(i) + 14} y={247 + k * 19} fontSize='12' fontWeight={hot ? 600 : 400} fill={hot ? ink : quiet}>{`${r.tag}: ${r.ids.join(', ')}`}</text>; })}</g>; };
const wire = (s, i) => busy.includes(s.name) ? <path key={s.name} d={`M${344 + i * 24} 108L${X(i) + W / 2} 147`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#tag-arrow)'/> : null;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 306' role='img' aria-label='The index decides who pays: the search or the save' fontSize='13'>
<defs><marker id='tag-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The index decides who pays: the search or the save</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Four shards, one note on each. Blue shards take part, and bold lines are what they read or write.</text>
<g data-claude-anchor='client'><rect x='290' y='72' width='180' height='36' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>{find && <text data-claude-text-id='ask' x='380' y='95' textAnchor='middle' fontWeight='600' fill={ink}>find notes tagged go</text>}{!find && <text data-claude-text-id='save' x='380' y='95' textAnchor='middle' fontWeight='600' fill={ink}>save note-003</text>}</g>
<g data-claude-anchor='wires'>{SHARDS.map(wire)}</g><g data-claude-anchor='shards'>{SHARDS.map(shard)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${busy.length} of 4 shards ${find ? 'asked' : 'written'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={local} style={btn(local)} onClick={() => setIndex('local')}>Local index</button>
<button type='button' aria-pressed={!local} style={{ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: !local ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: !local ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', marginRight: 16 }} onClick={() => setIndex('global')}>Global index</button>
<button type='button' aria-pressed={find} style={btn(find)} onClick={() => setAct('find')}>Find go</button>
<button type='button' aria-pressed={!find} style={btn(!find)} onClick={() => setAct('save')}>Save note-003</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{local && find && <span data-claude-text-id='say-local-find'>Each shard indexes only its own notes, so any of them might have one. The slowest of the four sets the time.</span>}
{local && !find && <span data-claude-text-id='say-local-save'>The note and its index rows are on the same shard, so one transaction covers them all.</span>}
{!local && find && <span data-claude-text-id='say-global-find'>s1 owns the tag go, so its index lists the ID of every note that has it. Reading the notes themselves takes another trip, to each one's shard.</span>}
{!local && !find && <span data-claude-text-id='say-global-save'>s2 stores the note, s1 updates go and s3 updates css. No ordinary transaction covers all three.</span>}
</div>
</div>
</div>;
};
