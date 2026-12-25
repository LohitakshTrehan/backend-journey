const WORDS = ['A', 'B', 'C', 'D', 'E'], OTHERS = ['F', 'G', 'H', 'I'];
const meaningList = place => place > 5 ? OTHERS : [...OTHERS.slice(0, place - 1), 'C', ...OTHERS.slice(place - 1)];
const fuse = (lists, k) => [...new Set(lists.flat())].map(id => { const ranks = lists.map(l => l.indexOf(id) + 1), parts = ranks.map(r => r > 0 ? 1 / (k + r) : 0); return { id, ranks, parts, score: parts.at(0) + parts.at(1), best: Math.min(...ranks.filter(r => r > 0)) }; }).sort((a, b) => b.score - a.score || a.best - b.best || (a.id < b.id ? -1 : 1));
const sum = (e, k) => e.ranks.filter(r => r > 0).map(r => `1/${k + r}`).join(' + ');
const says = (e, k) => `${sum(e, k)} = ${e.score.toFixed(4)}`;
export default () => {
const [k, setK] = useState(60);
const [place, setPlace] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const right = meaningList(place), fused = fuse([WORDS, right], k), full = 2 / (k + 1), c = fused.find(e => e.id === 'C'), lead = fused.at(0), a = fused.find(e => e.id === 'A');
const Y = i => 104 + i * 28, W = 236, cAt = fused.indexOf(c);
const item = (id, i, x) => <g key={id}><rect x={x} y={Y(i)} width='92' height='24' rx='6' fill={id === 'C' ? accent : 'none'} fillOpacity='0.14' stroke={id === 'C' ? accent : edge} strokeWidth={id === 'C' ? 2 : 1.25}/><text x={x + 12} y={Y(i) + 17} fill={quiet}>{i + 1}</text><text x={x + 46} y={Y(i) + 17} textAnchor='middle' fontWeight='600' fill={ink}>{id}</text></g>;
const bar = (e, i) => { const hot = e.id === 'C', w0 = e.parts.at(0) / full * W, w1 = e.parts.at(1) / full * W, tone = hot ? accent : quiet; return <g key={e.id}><text x='242' y={Y(i) + 17} textAnchor='middle' fontWeight='600' fill={ink}>{e.id}</text>{w0 > 0 && <rect x='258' y={Y(i) + 3} width={w0} height='18' rx='2' fill={tone} fillOpacity={hot ? 1 : 0.7}/>}{w1 > 0 && <rect x={258 + w0} y={Y(i) + 3} width={w1} height='18' rx='2' fill={tone} fillOpacity={hot ? 0.45 : 0.3}/>}<text x={266 + w0 + w1} y={Y(i) + 17} fontSize='12' fill={ink}>{e.score.toFixed(4)}</text></g>; };
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 384' role='img' aria-label='Being in both lists can beat being first in one' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Being in both lists can beat being first in one</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each place in a list gives 1 / (k + rank). Only ranks count, never the searches' own scores.</text>
<g data-claude-anchor='links' fill='none' stroke={accent} strokeWidth='1.5'><path d={`M116 ${Y(2) + 12}C180 ${Y(2) + 12} 170 ${Y(cAt) + 12} 230 ${Y(cAt) + 12}`}/>{place < 6 && <path d={`M644 ${Y(place - 1) + 12}C600 ${Y(place - 1) + 12} 620 ${Y(cAt) + 12} 566 ${Y(cAt) + 12}H${316 + c.score / full * W}`}/>}</g>
<g data-claude-anchor='bm25'><text data-claude-text-id='bm25-name' x='24' y='90' fontWeight='600' fill={ink}>BM25</text>{WORDS.map((id, i) => item(id, i, 24))}</g>
<g data-claude-anchor='meaning'><text data-claude-text-id='meaning-name' x='736' y='90' textAnchor='end' fontWeight='600' fill={ink}>By meaning</text>{right.map((id, i) => item(id, i, 644))}{place > 5 && <text data-claude-text-id='missing' x='690' y={Y(4) + 17} textAnchor='middle' fontSize='12' fill={quiet}>C isn't found</text>}</g>
<g data-claude-anchor='fused'><text data-claude-text-id='fused-name' x='236' y='90' fontWeight='600' fill={ink}>Fused, best first</text>{fused.map(bar)}</g>
<text data-claude-text-id='key' x='236' y='372' fontSize='12' fill={quiet}>Dark part: from BM25. Light part: from the other list.</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{lead.id === 'C' ? `C leads with ${says(c, k)}; A, first in one list, has ${says(a, k)}` : `A and F tie for first with ${says(a, k)}; C has ${says(c, k)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}><span data-claude-text-id='k-name'>k:</span>{[0, 2, 10, 60].map(v => <button key={v} type='button' aria-pressed={v === k} style={btn(v === k)} onClick={() => setK(v)}>{v}</button>)}<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', whiteSpace: 'nowrap', marginLeft: 12 }}>{`C's place by meaning: ${place > 5 ? 'not found' : place}`}<input type='range' min='1' max='6' step='1' value={place} onChange={e => setPlace(Number(e.target.value))} style={{ width: 150 }}/></label></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{place > 5 && <span data-claude-text-id='say-missing'>C has one part now, like everyone else, so the fused list takes the two lists' firsts, then their seconds, then their thirds.</span>}
{place < 6 && lead.id === 'C' && <span data-claude-text-id='say-both'>C is the only one in both lists, so it's the only one with two parts, and here they add up to more than a first place alone.</span>}
{place < 6 && lead.id !== 'C' && <span data-claude-text-id='say-first'>With k at 0, a first place is worth a whole 1, twice a second place. C's two parts don't reach it.</span>}
</div>
</div>
</div>;
};
