const AT = [[653, 158], [522, 256], [343, 186], [471, 95], [632, 230], [593, 38], [207, 165], [269, 220], [352, 88], [413, 25], [259, 59], [77, 249], [450, 198], [158, 97], [577, 114], [193, 23], [670, 49], [77, 55]];
const LINKS = [[4, 14, 16], [12, 4], [7, 8], [9, 12], [0, 1], [14, 16], [7, 13, 11], [2, 6], [2, 9, 10], [3, 8], [8, 15], [6, 13], [1, 3], [6, 11, 15, 17], [0, 5], [10, 13, 17], [5, 0], [13, 15]];
const QUERY = [499, 201], ENTRY = 11;
const away = i => Math.hypot(AT.at(i).at(0) - QUERY.at(0), AT.at(i).at(1) - QUERY.at(1));
const byNear = list => [...list].sort((a, b) => away(a) - away(b));
const TRUE3 = byNear(AT.map((_, i) => i)).slice(0, 3);
const searchLayer = ef => { let visit = [ENTRY], list = [ENTRY]; const trace = [{ id: ENTRY, from: null, list: [ENTRY] }]; while (visit.length > 0) { visit = byNear(visit); const c = visit.at(0); visit = visit.slice(1); if (list.length >= ef && away(c) > away(list.at(-1))) break; for (const e of LINKS.at(c)) { if (trace.some(t => t.id === e)) continue; if (list.length < ef || away(e) < away(list.at(-1))) { visit = [...visit, e]; list = byNear([...list, e]).slice(0, ef); } trace.push({ id: e, from: c, list }); } } return trace; };
export default () => {
const [ef, setEf] = useState(1);
const [back, setBack] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const trace = searchLayer(ef), n = trace.length - back, done = back === 0, seen = trace.slice(0, n), list = seen.at(-1).list, hits = TRUE3.filter(i => list.includes(i)).length;
const X = i => AT.at(i).at(0) + 34, Y = i => AT.at(i).at(1) + 62;
const span = (i, j) => { const dx = X(j) - X(i), dy = Y(j) - Y(i), f = 14 / Math.hypot(dx, dy); return `M${X(i) + dx * f} ${Y(i) + dy * f}L${X(j) - dx * f} ${Y(j) - dy * f}`; };
const pairs = LINKS.flatMap((l, i) => l.filter(j => j > i).map(j => ({ i, j })));
const used = (i, j) => seen.some(t => (t.id === i && t.from === j) || (t.id === j && t.from === i));
const dot = i => { const at = seen.findIndex(t => t.id === i), kept = list.includes(i); return <g key={i}>{TRUE3.includes(i) && <circle cx={X(i)} cy={Y(i)} r='19' fill='none' stroke={ink} strokeWidth='1.5'/>}<circle cx={X(i)} cy={Y(i)} r='13' fill={at < 0 ? 'none' : accent} fillOpacity={kept ? 1 : 0.16} stroke={at < 0 ? edge : accent} strokeWidth={at < 0 ? 1.25 : 2}/>{at >= 0 && <text x={X(i)} y={Y(i) + 4.5} textAnchor='middle' fontSize='12' fontWeight='600' fill={kept ? page : ink}>{at + 1}</text>}</g>; };
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='A short list gets stuck; a longer one finds the way around' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A short list gets stuck; a longer one finds the way around</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>18 linked vectors. Numbered: compared, in order. Filled: in the list now. Ringed: the true three nearest.</text>
<g data-claude-anchor='links'>{pairs.map(p => <path key={`${p.i}-${p.j}`} d={span(p.i, p.j)} stroke={used(p.i, p.j) ? accent : edge} strokeWidth={used(p.i, p.j) ? 2 : 1.25}/>)}</g>
<g data-claude-anchor='vectors'>{AT.map((_, i) => dot(i))}</g>
<g data-claude-anchor='query'><path d='M533 254l9 9l-9 9l-9 -9z' fill={ink}/><text data-claude-text-id='query-label' x='548' y='267' fontWeight='600' fill={ink}>the query</text></g>
<text data-claude-text-id='enter' x='111' y='343' textAnchor='middle' fontSize='12' fill={quiet}>the search enters here</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{done ? `ef_search ${ef}: ${hits} of the true 3 found, ${n} of ${AT.length} vectors compared` : `ef_search ${ef}: ${n} of ${AT.length} vectors compared so far`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 13 }}><label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}>{`ef_search: ${ef}`}<input type='range' min='1' max='6' step='1' value={ef} onChange={e => { setEf(Number(e.target.value)); setBack(0); }} style={{ width: 180 }}/></label><button type='button' disabled={n === 1} style={btn(n === 1)} onClick={() => setBack(b => Math.min(trace.length - 1, b + 1))}>Back</button><button type='button' disabled={done} style={btn(done)} onClick={() => setBack(b => Math.max(0, b - 1))}>Next</button></div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{!done && <span data-claude-text-id='say-step'>A vector joins the list if there's room, or if it's nearer the query than the worst one there, which then leaves. The search goes on from the nearest one it hasn't followed yet.</span>}
{done && ef === 1 && <span data-claude-text-id='say-1'>With a list of one, the search follows the best vector so far. Every neighbor of vector 5 is farther from the query, so it stops, on the wrong side of a gap.</span>}
{done && ef === 2 && <span data-claude-text-id='say-2'>Room for a second lets the search look past vector 6 too. But 7 and 8 are farther than both, so neither joins, and it stops.</span>}
{done && ef === 3 && <span data-claude-text-id='say-3'>Now vector 7 fits in the list, although it's farther from the query than 5 and 6. Its neighbor is 9, on the other side of the gap, and that leads to the true three.</span>}
{done && ef > 3 && <span data-claude-text-id='say-more'>A list of three had already found them all, in 12 comparisons. Extra room only makes the search look further before it stops.</span>}
</div>
</div>
</div>;
};
