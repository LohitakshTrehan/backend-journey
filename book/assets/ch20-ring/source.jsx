const NODES = ['n0', 'n1', 'n2', 'n3', 'n4'];
const LOADS = [{ v: 1, four: [17106, 62263, 4385, 16246, 0], five: [17106, 62263, 4385, 9466, 6780] }, { v: 10, four: [23794, 20391, 32379, 23436, 0], five: [21639, 18848, 29759, 21105, 8649] }, { v: 100, four: [24520, 23413, 25842, 26225, 0], five: [21954, 18866, 18174, 20891, 20115] }];
const times = (a, b) => { let carry = 0; return [0, 1, 2, 3].map(k => { const sum = [0, 1, 2, 3].filter(i => i <= k).reduce((s, i) => s + a.at(i) * b.at(k - i), carry); carry = Math.floor(sum / 65536); return sum % 65536; }); };
const fold = x => [x.at(0) ^ ((x.at(2) >> 1) + (x.at(3) % 2) * 32768), x.at(1) ^ (x.at(3) >> 1), x.at(2), x.at(3)];
const mix = x => fold(times(fold(times(fold(x), [0x8ccd, 0xed55, 0xafd7, 0xff51])), [0xec53, 0x1a85, 0xb9fe, 0xc4ce]));
const hash = key => mix(Array.from(key).reduce((h, c) => times([h.at(0) ^ c.charCodeAt(0), h.at(1), h.at(2), h.at(3)], [0x01b3, 0, 0x0100, 0]), [0x2325, 0x8422, 0x9ce4, 0xcbf2]));
const turn = key => hash(key).reduce((low, limb) => (low + limb) / 65536, 0);
const POINTS = NODES.flatMap((name, n) => Array.from({ length: 100 }, (_, i) => ({ n, i, at: turn(`${name}#${i}`) })));
const ringOf = (v, five) => POINTS.filter(p => p.i < v && (five || p.n < 4)).sort((a, b) => a.at - b.at);
const arcsOf = pts => pts.map((p, k) => ({ n: p.n, from: k === 0 ? pts.at(-1).at - 1 : pts.at(k - 1).at, to: p.at }));
const ownerOf = (pts, at) => pts.find(p => p.at >= at) ?? pts.at(0);
const KEY = turn('user-34');
const pct = keys => `${(keys / 1000).toFixed(1)}%`;
export default () => {
const [v, setV] = useState(1);
const [five, setFive] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const CX = 180, CY = 238, R = 112, BX = 424, S = 3.9;
const px = (at, r) => (CX + r * Math.sin(at * 2 * Math.PI)).toFixed(1), py = (at, r) => (CY - r * Math.cos(at * 2 * Math.PI)).toFixed(1);
const shade = n => n === 4 ? accent : `color-mix(in srgb, var(--cds-text-primary) ${[12, 27, 43, 60].at(n)}%, var(--cds-surface-1))`;
const pts = ringOf(v, five), arcs = arcsOf(pts), load = LOADS.find(l => l.v === v), now = five ? load.five : load.four, count = five ? 5 : 4, fair = 100000 / count, busiest = (Math.max(...now) / fair).toFixed(2);
const curve = (a, b, r) => `M${px(a, r)} ${py(a, r)}A${r} ${r} 0 ${b - a > 0.5 ? 1 : 0} 1 ${px(b, r)} ${py(b, r)}`;
const owner = ownerOf(pts, KEY);
const bar = n => { const y = 112 + n * 40, here = now.at(n), took = five && n < 4 ? load.four.at(n) - here : 0, gone = n === 4 && !five; return <g key={n}><text x='396' y={y + 16} fontWeight='600' fill={gone ? quiet : ink}>{NODES.at(n)}</text>{gone ? <text x={BX} y={y + 16} fontSize='12' fill={quiet}>not here yet</text> : <g><rect x={BX} y={y} width={here / 1000 * S} height='22' fill={shade(n)} stroke={edge}/>{took > 0 && <rect x={BX + here / 1000 * S} y={y} width={took / 1000 * S} height='22' fill={accent} fillOpacity='0.14' stroke={accent} strokeDasharray='3 3'/>}<text x='736' y={y + 16} textAnchor='end' fill={ink}>{pct(here)}</text></g>}</g>; };
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const many = k => <button key={k} type='button' aria-pressed={v === k} style={btn(v === k)} onClick={() => setV(k)}>{k === 1 ? '1 point each' : `${k} points each`}</button>;
return <div>
<svg viewBox='0 0 760 406' role='img' aria-label='One point per node gives n1 most of the ring; many points even it out' fontSize='13'>
<defs><marker id='ring-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={ink}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One point per node gives n1 most of the ring; many points even it out</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A shade is a node. A point owns the arc that ends at it, going clockwise.</text>
<g data-claude-anchor='ring'><text data-claude-text-id='zero' x={CX} y='88' textAnchor='middle' fontSize='12' fill={quiet}>0 and 2^64 meet here</text><path d={`M${CX} 94V108`} stroke={quiet} strokeWidth='1.5'/>
{NODES.map((name, n) => <path key={name} d={arcs.filter(a => a.n === n).map(a => curve(a.from, a.to, R)).join('')} fill='none' stroke={shade(n)} strokeWidth='22'/>)}
{v < 100 && pts.map(p => <path key={`${p.n}-${p.i}`} d={`M${px(p.at, R - 13)} ${py(p.at, R - 13)}L${px(p.at, R + 13)} ${py(p.at, R + 13)}`} stroke={p.n === 4 ? accent : ink} strokeWidth={v === 1 ? 2.5 : 1.5}/>)}
{v === 1 && pts.map(p => <text key={p.n} x={px(p.at, R + 28)} y={Number(py(p.at, R + 28)) + 4} textAnchor='middle' fontWeight='600' fill={ink}>{NODES.at(p.n)}</text>)}
<text x={CX} y={v === 1 ? CY - 20 : CY + 5} textAnchor='middle' fill={ink}>{`${pts.length} points`}</text></g>
{v === 1 && <g data-claude-anchor='key'><path d={curve(KEY + 0.012, owner.at - 0.004, R - 24)} fill='none' stroke={ink} strokeWidth='1.5' markerEnd='url(#ring-arrow)'/><circle cx={px(KEY, R)} cy={py(KEY, R)} r='5' fill={ink} stroke={page} strokeWidth='2'/><text data-claude-text-id='key' x='98' y='270' fontSize='12' fill={ink}>key user-34</text></g>}
<g data-claude-anchor='shares'><text data-claude-text-id='shares' x='396' y='88' fontWeight='600' fill={ink}>Share of the lab's 100,000 keys</text>{[0, 1, 2, 3, 4].map(bar)}<path d={`M${BX + fair / 1000 * S} 104V304`} stroke={ink} strokeWidth='1.5' strokeDasharray='5 4'/><text x={BX + fair / 1000 * S} y='322' textAnchor='middle' fontSize='12' fill={ink}>{`a fair share: ${fair / 1000}%`}</text>
{five && <g><rect x='396' y='346' width='22' height='14' fill={accent} fillOpacity='0.14' stroke={accent} strokeDasharray='3 3'/><text data-claude-text-id='taken' x='428' y='358' fontSize='12' fill={ink}>keys that n4 took from that node</text></g>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${five ? `n4 took ${pct(now.at(4))} of the keys` : 'Four nodes'}. The busiest holds ${busiest} times its fair share.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>{[1, 10, 100].map(many)}
<button type='button' style={btn(false)} onClick={() => setFive(f => !f)}>{five ? 'Remove n4' : 'Add n4'}</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{v === 1 && five && <span data-claude-text-id='say-1-five'>n4's only point cut n3's arc in two and took the first part, user-34 included. n1 still holds 62.3%.</span>}
{v === 1 && !five && <span data-claude-text-id='say-1-four'>The gap before n1's point happens to be the longest, so n1 holds most of the keys. user-34 belongs to n3.</span>}
{v === 10 && five && <span data-claude-text-id='say-10-five'>n4's ten points took keys from every node, but its arcs add up to less than a fair share.</span>}
{v === 10 && !five && <span data-claude-text-id='say-10-four'>Each node owns ten arcs, some long and some short.</span>}
{v === 100 && five && <span data-claude-text-id='say-100-five'>n4 took about a fifth of the keys, some from every node.</span>}
{v === 100 && !five && <span data-claude-text-id='say-100-four'>Each node owns a hundred thin arcs, and they add up to nearly the same.</span>}
</div>
</div>
</div>;
};
