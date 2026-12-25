const ROOM = 291, REUSED = 205;
const pagesFor = (updates, indexed) => indexed ? Math.floor(updates / ROOM) + 1 : 1;
const slotsIn = (updates, indexed) => Math.min(updates + 1, indexed ? ROOM : REUSED);
const size = pages => `${pages} page${pages === 1 ? '' : 's'}, ${pages * 8} KB`;
export default () => {
const [s, setS] = useState({ updates: 10000, indexed: true, cleaned: '' });
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const { updates, indexed, cleaned } = s, grown = pagesFor(updates, indexed), pages = cleaned === 'full' ? 1 : grown, one = pages === 1;
const used = cleaned === 'full' || (cleaned !== '' && one) ? 1 : cleaned !== '' ? 0 : slotsIn(updates, indexed), at = cleaned === 'full' ? 0 : one ? slotsIn(updates, indexed) - 1 : -1;
const X = i => 24 + (i % 7) * 42, Y = i => 84 + Math.floor(i / 7) * 42, PITCH = 360 / 97;
const strip = Array.from({ length: cleaned === '' ? Math.ceil(used / 97) : 0 }, (_, r) => ({ y: 100.5 + r * 9, to: 376 + Math.min(97, used - r * 97) * PITCH }));
const noVacuum = !indexed || updates === 0 || cleaned !== '', noFull = !indexed || updates === 0 || cleaned === 'full' || (cleaned !== '' && one);
const btn = (off, on) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, margin: on ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const row = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 8 };
return <div>
<svg viewBox='0 0 760 324' role='img' aria-label='A page can run out of slots long before it runs out of space' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A page can run out of slots long before it runs out of space</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One row, updated again and again. Each version takes a 4-byte slot, and an 8 KB page has room for 291.</text>
<g data-claude-anchor='table'>{Array.from({ length: grown }, (_, i) => { const live = i === pages - 1, given = i >= pages; return <g key={i} opacity={given ? 0.6 : 1}><rect x={X(i)} y={Y(i)} width='36' height='36' rx='4' fill={live ? accent : given || cleaned !== '' ? 'none' : tint} fillOpacity={live ? 0.16 : 1} stroke={live ? accent : edge} strokeWidth={live ? 2 : 1.25} strokeDasharray={given ? '3 4' : 'none'}/>{live && <text x={X(i) + 18} y={Y(i) + 22} textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>live</text>}</g>; })}</g>
<text x='24' y='310' fontSize='12' fill={quiet}>{cleaned === 'full' && grown > 1 ? `The table's one page, and the ${grown - 1} it gave back` : 'The table, one square for each page'}</text>
<g data-claude-anchor='page'><text x='376' y='84' fontWeight='600' fill={ink}>{one ? 'Inside its only page' : 'Inside any page but the last'}</text>
<rect x='376' y='96' width='360' height='190' fill='none' stroke={edge} strokeWidth='1.25'/>
{strip.map(l => <path key={l.y} d={`M376 ${l.y}H${l.to.toFixed(2)}`} fill='none' stroke={quiet} strokeWidth='7' strokeDasharray={`${(PITCH - 1).toFixed(4)} 1`}/>)}
{at >= 0 && <path d={`M${(376 + (at % 97) * PITCH).toFixed(2)} ${100.5 + Math.floor(at / 97) * 9}h${(PITCH - 1).toFixed(2)}`} fill='none' stroke={accent} strokeWidth='7'/>}
<text x='556' y='172' textAnchor='middle' fill={ink}>{one && !indexed && updates >= REUSED ? 'about 200 slots, used again and again' : one ? `${used} of 291 slots taken` : cleaned !== '' ? 'no slots taken' : '291 dead slots: 1,164 bytes of 8,192'}</text>
{!one && cleaned === '' && <g><text data-claude-text-id='rest-1' x='556' y='202' textAnchor='middle' fill={ink}>The rest is empty, but a new version needs a slot,</text><text data-claude-text-id='rest-2' x='556' y='221' textAnchor='middle' fill={ink}>so it goes on the next page.</text></g>}
{!one && cleaned !== '' && <text data-claude-text-id='rest-free' x='556' y='202' textAnchor='middle' fill={ink}>All of it is free for later rows.</text>}
{one && !indexed && updates >= REUSED && <text data-claude-text-id='rest-reused' x='556' y='202' textAnchor='middle' fill={ink}>Pruning an old version frees its slot at once.</text>}
{one && cleaned !== '' && <text data-claude-text-id='rest-live' x='556' y='202' textAnchor='middle' fill={ink}>It belongs to the live row.</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{cleaned === 'plain' && !one ? `Still ${size(pages)}: the live row is in the last one` : `${size(pages)}, for one live row`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap', marginBottom: 12 }}><span style={{ width: 110 }}>{`Updates: ${updates.toLocaleString('en-US')}`}</span><input type='range' min='0' max='10000' step='50' value={updates} onChange={e => setS({ updates: Number(e.target.value), indexed, cleaned: '' })} style={{ width: 220 }}/></label>
<div style={row}>
<button type='button' aria-pressed={!indexed} style={btn(false, !indexed)} onClick={() => setS(o => o.indexed ? { ...o, indexed: false, cleaned: '' } : o)}>n has no index</button>
<button type='button' aria-pressed={indexed} style={btn(false, indexed)} onClick={() => setS(o => o.indexed && o.cleaned === '' ? o : { ...o, indexed: true, cleaned: '' })}>n is indexed</button>
<button type='button' disabled={noVacuum} style={{ ...btn(noVacuum, false), margin: '1px 1px 1px 17px' }} onClick={() => setS(o => ({ ...o, cleaned: 'plain' }))}>VACUUM</button>
<button type='button' disabled={noFull} style={btn(noFull, false)} onClick={() => setS(o => ({ ...o, cleaned: 'full' }))}>VACUUM FULL</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{cleaned === '' && updates === 0 && <span data-claude-text-id='say-zero'>One row, one slot. Drag the slider to update it.</span>}
{cleaned === '' && updates > 0 && !indexed && <span data-claude-text-id='say-hot'>With no index on n, the new versions stay on the same page. Each time it's nearly full, Postgres prunes the old ones. In most runs, one page was enough.</span>}
{cleaned === '' && updates > 0 && indexed && one && <span data-claude-text-id='say-room'>Every version still has a slot on the first page.</span>}
{cleaned === '' && indexed && !one && <span>{`The dead slots take about ${Math.round(updates * 4 / 1000)} KB in all. The picture only counts slots: the measured table took 35 to 37 pages for 10,000 updates.`}</span>}
{cleaned === 'plain' && !one && <span data-claude-text-id='say-vacuum'>VACUUM cleared the dead slots. It gives back only empty pages at the very end of the table, and the last page isn't empty.</span>}
{cleaned === 'plain' && one && <span data-claude-text-id='say-vacuum-one'>VACUUM cleared the dead slots, so later rows can use them.</span>}
{cleaned === 'full' && <span data-claude-text-id='say-full'>VACUUM FULL wrote the live row into a new file and dropped the old one, with the table locked meanwhile.</span>}
</div>
</div>
</div>;
};
