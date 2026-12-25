const WORDS = ['The', 'cat', 'sat', 'down'];
const QUERIES = [[1, 1], [2, 1], [1, 2], [2, 1]], KEYS = [[1, 1], [0, 2], [2, 0], [0, 0]], VALUES = [[1, 0], [0, 4], [2, 1], [1, 2]];
const dot = (a, b) => a.reduce((s, x, i) => s + x * b.at(i), 0);
const softmax = xs => { const max = Math.max(...xs), e = xs.map(x => Math.exp(x - max)), sum = e.reduce((a, b) => a + b, 0); return e.map(x => x / sum); };
const attend = i => { const q = QUERIES.at(i), scores = KEYS.map((k, j) => j <= i ? dot(q, k) / Math.sqrt(q.length) : -Infinity), weights = softmax(scores); return { scores, weights, out: [0, 1].map(d => weights.reduce((s, w, j) => s + w * VALUES.at(j).at(d), 0)) }; };
const pct = w => w === 1 ? '100%' : `${(100 * w).toFixed(1)}%`;
const pair = v => `(${v.map(x => Number.isInteger(x) ? x : x.toFixed(2)).join(', ')})`;
export default () => {
const [at, setAt] = useState(2);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const r = attend(at), q = QUERIES.at(at), W = 100, X = j => 168 + j * 108, FLOOR = 290;
const box = (x, y, w, h, on, grey) => <rect x={x} y={y} width={w} height={h} rx='8' fill={on ? accent : grey ? tint : 'none'} fillOpacity={on ? 0.14 : 1} stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/>;
const mid = (x, y, word, m) => <text x={x} y={y} textAnchor='middle' fontWeight={m.fontWeight || 400} fontSize={m.fontSize || 13} fill={m.fill || ink}>{word}</text>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `1px solid ${on ? accent : edge}`, background: on ? `color-mix(in srgb, ${accent} 14%, transparent)` : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 380' role='img' aria-label='Each position blends the values whose keys match its query' fontSize='13'>
<defs><marker id='attend-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each position blends the values whose keys match its query</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Made-up vectors of two numbers, so d = 2. Grey words come later: masked, they take no part.</text>
<g data-claude-anchor='query'>{box(24, 100, 116, 44, true, false)}{mid(82, 119, `${WORDS.at(at)}'s query`, { fontWeight: 600 })}{mid(82, 136, pair(q), {})}<path d={`M82 146V161H${X(at) + W / 2}`} fill='none' stroke={quiet} strokeWidth='1.5'/>{WORDS.slice(0, at + 1).map((word, j) => <path key={word} d={`M${X(j) + W / 2} 161V147`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#attend-arrow)'/>)}</g>
<g data-claude-anchor='labels'><text data-claude-text-id='score' x='24' y='184' fontWeight='600' fill={ink}>score</text><text data-claude-text-id='score-how' x='24' y='202' fontSize='12' fill={quiet}>dot product, ÷ √d</text><text data-claude-text-id='weight' x='24' y='272' fontWeight='600' fill={ink}>weight</text><text data-claude-text-id='weight-how' x='24' y='290' fontSize='12' fill={quiet}>softmax of the scores</text></g>
{WORDS.map((word, j) => { const off = j > at, c = X(j) + W / 2, w = r.weights.at(j), k = KEYS.at(j); return <g key={word}>{mid(c, 88, word, { fontWeight: 600, fill: off ? quiet : ink })}{box(X(j), 100, W, 44, false, off)}{mid(c, 119, 'key', { fontSize: 12, fill: quiet })}{mid(c, 136, pair(k), { fill: off ? quiet : ink })}{off ? mid(c, 193, 'masked', { fill: quiet }) : <g>{mid(c, 184, `${q.at(0)}×${k.at(0)} + ${q.at(1)}×${k.at(1)} = ${dot(q, k)}`, { fontSize: 12 })}{mid(c, 202, `÷ √2 = ${r.scores.at(j).toFixed(2)}`, { fontSize: 12 })}</g>}<path d={`M${X(j)} ${FLOOR}h${W}`} stroke={edge} strokeWidth='1.25'/>{!off && <rect x={c - 22} y={FLOOR - w * 52} width='44' height={w * 52} fill={accent}/>}{mid(c, FLOOR - w * 52 - 6, off ? '0%' : pct(w), { fontWeight: off ? 400 : 600, fill: off ? quiet : ink })}{box(X(j), 306, W, 44, false, off)}{mid(c, 325, 'value', { fontSize: 12, fill: quiet })}{mid(c, 342, pair(VALUES.at(j)), { fill: off ? quiet : ink })}{!off && <path d={`M${c} 351V365`} stroke={quiet} strokeWidth='1.5'/>}</g>; })}
<g data-claude-anchor='output'><path d={`M${X(0) + W / 2} 365H678V353`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#attend-arrow)'/>{box(620, 306, 116, 44, true, false)}{mid(678, 325, `${WORDS.at(at)}'s output`, { fontWeight: 600 })}{mid(678, 342, pair(r.out), {})}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${WORDS.at(at)} takes ${WORDS.slice(0, at + 1).map((word, j) => `${pct(r.weights.at(j))} from ${j === at ? 'itself' : word}`).join(', ')}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}><span data-claude-text-id='who'>Who asks:</span>{WORDS.map((word, j) => <button key={word} type='button' aria-pressed={at === j} style={btn(at === j)} onClick={() => setAt(j)}>{word}</button>)}</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{at === 0 && <span data-claude-text-id='say-0'>The first word may look only at itself, so all the weight is its own, and its output is its own value.</span>}
{at === 1 && <span data-claude-text-id='say-1'>The's key fits this query better than cat's own key does, 2.12 against 1.41, and the softmax gives it about two thirds of the weight.</span>}
{at === 2 && <span data-claude-text-id='say-2'>cat's key fits sat's query best, so cat gives the most. The other two still give their share: a blend, not a pick.</span>}
{at === 3 && <span data-claude-text-id='say-3'>down's own key scores 0 and still gets 3.3%: a softmax gives every word that isn't masked some weight.</span>}
</div>
</div>
</div>;
};
