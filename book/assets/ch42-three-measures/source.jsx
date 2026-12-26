const Q = [1, 0], A = [0.6, 0.8];
const dot = (a, b) => a.reduce((s, x, i) => s + x * b.at(i), 0);
const norm = v => Math.sqrt(dot(v, v));
const cosineDistance = (a, b) => 1 - dot(a, b) / (norm(a) * norm(b));
const apart = (a, b) => norm(a.map((x, i) => x - b.at(i)));
const textB = len => [0.8 * len, 0.6 * len];
const measures = len => { const b = textB(len); return [{ id: 'cosine', a: cosineDistance(Q, A), b: cosineDistance(Q, b) }, { id: 'inner', a: -dot(Q, A), b: -dot(Q, b) }, { id: 'euclid', a: apart(Q, A), b: apart(Q, b) }]; };
const nearer = m => Math.abs(m.a - m.b) < 1e-9 ? 'a tie' : m.a < m.b ? 'A' : 'B';
const num = x => `${x < 0 ? '\u2212' : ''}${Math.abs(x).toFixed(2)}`;
const verdict = len => { const [c, i, e] = measures(len).map(nearer); if (i === 'a tie') return 'the inner product can\'t decide, the other two pick B'; if (i === 'A') return 'the inner product picks A, the other two pick B'; if (e === 'A') return 'Euclidean distance picks A, the other two pick B'; return `all three pick ${c}`; };
export default () => {
const [n, setN] = useState(40);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const len = n / 20, rows = measures(len), X = x => 48 + x * 150, Y = y => 304 - y * 150, b = textB(len);
const row = (i, y) => { const m = rows.at(i), p = nearer(m), wrong = p === 'A', tie = p === 'a tie'; return <g key={m.id}>{!tie && <rect x={wrong ? 552 : 604} y={y - 17} width='50' height='25' rx='6' fill={wrong ? bad : accent} fillOpacity='0.14' stroke={wrong ? bad : accent} strokeWidth='1.5'/>}<text x='595' y={y} textAnchor='end' fill={ink}>{num(m.a)}</text><text x='647' y={y} textAnchor='end' fill={ink}>{num(m.b)}</text><text x='668' y={y} fontWeight='600' fill={wrong ? bad : ink}>{wrong ? 'A, misled' : p}</text></g>; };
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 344' role='img' aria-label='Direction is the meaning; length can mislead' fontSize='13'>
<defs><marker id='near-ink' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={ink}/></marker><marker id='near-quiet' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker><marker id='near-accent' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Direction is the meaning; length can mislead</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Which text is nearer the query? In each row, the smaller number wins. Dashed: the straight-line distances.</text>
<g data-claude-anchor='plane'>
<path d={`M${X(1)} ${Y(0)}A150 150 0 0 0 ${X(0)} ${Y(1)}`} fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='unit' x='52' y='146' fontSize='12' fill={quiet}>length 1</text>
<path d={`M${X(1)} ${Y(0)}L${X(0.6)} ${Y(0.8)}M${X(1)} ${Y(0)}L${X(b.at(0))} ${Y(b.at(1))}`} fill='none' stroke={quiet} strokeWidth='1.25' strokeDasharray='4 4'/>
<path d={`M${X(0)} ${Y(0)}L${X(0.6)} ${Y(0.8)}`} stroke={quiet} strokeWidth='2' markerEnd='url(#near-quiet)'/>
<path d={`M${X(0)} ${Y(0)}L${X(b.at(0))} ${Y(b.at(1))}`} stroke={accent} strokeWidth='2.5' markerEnd='url(#near-accent)'/>
<path d={`M${X(0)} ${Y(0)}H${X(1)}`} stroke={ink} strokeWidth='2.5' markerEnd='url(#near-ink)'/>
<text data-claude-text-id='a' x='126' y='172' fontWeight='600' fill={ink}>A</text><text x={X(b.at(0)) + (n > 15 && n < 19 ? -18 : 6)} y={Y(b.at(1)) - (n > 15 && n < 19 ? 4 : 7)} fontWeight='600' fill={ink}>B</text><text data-claude-text-id='query' x='128' y='326' textAnchor='middle' fontWeight='600' fill={ink}>the query</text>
</g>
<g data-claude-anchor='measures'>
<text data-claude-text-id='head-a' x='595' y='102' textAnchor='end' fontWeight='600' fill={ink}>A</text><text data-claude-text-id='head-b' x='647' y='102' textAnchor='end' fontWeight='600' fill={ink}>B</text><text data-claude-text-id='head-pick' x='668' y='102' fontWeight='600' fill={ink}>Nearer</text><path d='M396 114H736M396 172H736M396 230H736' stroke={edge} strokeWidth='1'/>
<text data-claude-text-id='cosine' x='396' y='138' fill={ink}>Cosine distance</text><text data-claude-text-id='cosine-why' x='396' y='156' fontSize='12' fill={quiet}>the angle alone</text>{row(0, 146)}
<text data-claude-text-id='inner' x='396' y='196' fill={ink}>Negative inner</text><text data-claude-text-id='inner-2' x='396' y='214' fill={ink}>product</text>{row(1, 204)}
<text data-claude-text-id='euclid' x='396' y='254' fill={ink}>Euclidean distance</text><text data-claude-text-id='euclid-why' x='396' y='272' fontSize='12' fill={quiet}>tip to tip, dashed</text>{row(2, 262)}
</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`B is ${len.toFixed(2)} long: ${verdict(len)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 13 }}><label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', whiteSpace: 'nowrap' }}>{`B's length: ${len.toFixed(2)}`}<input type='range' min='5' max='50' step='1' value={n} onChange={e => setN(Number(e.target.value))} style={{ width: 200 }}/></label><button type='button' disabled={n === 20} style={btn(n === 20)} onClick={() => setN(20)}>Make it 1</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{n === 20 && <span data-claude-text-id='say-one'>Both texts now end on the curve, as all of EmbeddingGemma's vectors do. With no length to mislead, the three measures always agree on the order.</span>}
{n > 29 && <span data-claude-text-id='say-long'>B points closer to where the query points than A does. But it's so long that its tip is farther from the query's tip.</span>}
{n < 16 && <span data-claude-text-id='say-short'>The inner product grows with length, so a short B scores badly whatever its direction. The cosine divides the lengths out.</span>}
{n > 15 && n < 30 && n !== 20 && <span data-claude-text-id='say-close'>B's length is near enough to 1 that nothing is misled here. The angle, and so the cosine distance, hasn't changed at all.</span>}
</div>
</div>
</div>;
};
