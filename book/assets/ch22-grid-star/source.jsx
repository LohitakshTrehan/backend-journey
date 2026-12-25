const CASES = [{ kind: 'grid', start: 0, name: 'Grid, from a corner' }, { kind: 'grid', start: 12, name: 'Grid, from the middle' }, { kind: 'star', start: 1, name: 'Star, from a leaf' }, { kind: 'star', start: 0, name: 'Star, from the hub' }];
const neighbors = (kind, i) => { if (kind === 'star') return i === 0 ? Array.from({ length: 24 }, (_, k) => k + 1) : [0]; const r = Math.floor(i / 5), c = i % 5; return [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]].filter(p => p.every(n => n >= 0 && n < 5)).map(p => p.at(0) * 5 + p.at(1)); };
const flood = (kind, start) => { const got = [{ node: start, hop: 0, from: -1 }], sent = []; for (let k = 0; k < got.length; k += 1) { const me = got.at(k); neighbors(kind, me.node).filter(n => n !== me.from).forEach(to => { sent.push({ from: me.node, to, hop: me.hop + 1 }); if (!got.some(g => g.node === to)) got.push({ node: to, hop: me.hop + 1, from: me.node }); }); } return { got, sent, hops: Math.max(...got.map(g => g.hop)) }; };
const place = (kind, i) => { if (kind === 'grid') return { x: 60 + (i % 5) * 66, y: 98 + Math.floor(i / 5) * 58 }; if (i === 0) return { x: 192, y: 214 }; const a = (i - 1) * Math.PI / 12 - Math.PI / 2; return { x: 192 + 120 * Math.cos(a), y: 214 + 120 * Math.sin(a) }; };
export default () => {
const [kind, setKind] = useState('grid');
const [edge, setEdge] = useState(true);
const [hop, setHop] = useState(8);
const [play, setPlay] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', line = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const startOf = (k, e) => k === 'grid' ? e ? 0 : 12 : e ? 1 : 0;
const start = startOf(kind, edge), run = flood(kind, start), at = Math.min(hop, run.hops), done = at === run.hops, R = kind === 'grid' ? 15 : 12;
useEffect(() => { if (!play) return undefined; if (done) { setPlay(false); return undefined; } const t = setTimeout(() => setHop(at + 1), 700); return () => clearTimeout(t); }, [play, at, done]);
const reached = run.got.filter(g => g.hop <= at), sent = run.sent.filter(m => m.hop <= at).length, late = run.sent.length - sent;
const choose = (k, e) => { setKind(k); setEdge(e); setPlay(false); setHop(flood(k, startOf(k, e)).hops); };
const go = (a, b, gap) => { const p = place(kind, a), q = place(kind, b), d = Math.hypot(q.x - p.x, q.y - p.y), ux = (q.x - p.x) / d, uy = (q.y - p.y) / d; return `M${(p.x + ux * gap).toFixed(1)} ${(p.y + uy * gap).toFixed(1)}L${(q.x - ux * gap).toFixed(1)} ${(q.y - uy * gap).toFixed(1)}`; };
const wires = Array.from({ length: 25 }, (_, i) => neighbors(kind, i).filter(n => n > i).map(n => go(i, n, R)).join('')).join('');
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 372' role='img' aria-label='Corner to corner on the grid takes 8 hops; through a hub, 2' fontSize='13'>
<defs><marker id='flood-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Corner to corner on the grid takes 8 hops; through a hub, 2</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each node passes a new value once to its neighbors, except the one it came from.</text>
<g data-claude-anchor='network'><path d={wires} fill='none' stroke={line} strokeWidth='1.25'/>{run.sent.filter(m => m.hop === at && at > 0).map(m => <path key={`${m.from}-${m.to}`} d={go(m.from, m.to, R + 1)} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#flood-arrow)'/>)}{Array.from({ length: 25 }, (_, i) => { const p = place(kind, i), g = run.got.find(n => n.node === i), has = g.hop <= at, fresh = g.hop === at; return <g key={i}><circle cx={p.x} cy={p.y} r={R} fill={fresh ? accent : has ? tint : 'none'} fillOpacity={fresh ? 0.16 : 1} stroke={fresh ? accent : line} strokeWidth={fresh ? 2 : 1.25}/>{has && <text x={p.x} y={p.y + 4.5} textAnchor='middle' fontSize='12' fontWeight={fresh ? 600 : 400} fill={ink}>{g.hop}</text>}</g>; })}</g>
<g data-claude-anchor='compare'><text data-claude-text-id='where' x='410' y='92' fontSize='12' fill={quiet}>one value, to all 25 nodes</text><text data-claude-text-id='hops' x='604' y='92' textAnchor='end' fontSize='12' fill={quiet}>hops</text><text data-claude-text-id='time' x='658' y='92' textAnchor='end' fontSize='12' fill={quiet}>time</text><text data-claude-text-id='messages' x='728' y='92' textAnchor='end' fontSize='12' fill={quiet}>messages</text>
{CASES.map((c, i) => { const f = flood(c.kind, c.start), y = 104 + i * 42, mine = c.kind === kind && c.start === start; return <g key={c.name}><rect x='400' y={y} width='336' height='34' rx='8' fill={mine ? accent : 'none'} fillOpacity='0.14' stroke={mine ? accent : line} strokeWidth={mine ? 2 : 1.25}/><text x='410' y={y + 22} fontWeight={mine ? 600 : 400} fill={ink}>{c.name}</text><text x='600' y={y + 22} textAnchor='end' fontWeight={mine ? 600 : 400} fill={ink}>{f.hops}</text><text x='658' y={y + 22} textAnchor='end' fontWeight={mine ? 600 : 400} fill={ink}>{`${f.hops * 100} ms`}</text><text x='726' y={y + 22} textAnchor='end' fontWeight={mine ? 600 : 400} fill={ink}>{f.sent.length}</text></g>; })}
<text data-claude-text-id='key-1' x='410' y='296' fontSize='12' fill={quiet}>A number is the hop at which the node got the value.</text><text data-claude-text-id='key-2' x='410' y='314' fontSize='12' fill={quiet}>Blue nodes got it at this hop. Arrows are its messages.</text><text data-claude-text-id='key-3' x='410' y='332' fontSize='12' fill={quiet}>Every message takes 100 ms, as in the lab.</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{done ? `${run.hops} ${run.hops === 1 ? 'hop' : 'hops'}, so ${run.hops * 100} ms. ${run.sent.length} messages in all${late === 0 ? '' : `, ${late} still on ${late === 1 ? 'its' : 'their'} way`}` : at === 0 ? 'At the start: 1 of 25 nodes has it, and no message has arrived' : `After hop ${at}, at ${at * 100} ms: ${reached.length} of 25 nodes have it, and ${sent} ${sent === 1 ? 'message has' : 'messages have'} arrived`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={kind === 'grid'} style={btn(kind === 'grid')} onClick={() => choose('grid', edge)}>Grid</button>
<button type='button' aria-pressed={kind === 'star'} style={btn(kind === 'star')} onClick={() => choose('star', edge)}>Star</button>
<button type='button' aria-pressed={edge} style={{ ...btn(edge), marginLeft: 12 }} onClick={() => choose(kind, true)}>Start at the edge</button>
<button type='button' aria-pressed={!edge} style={btn(!edge)} onClick={() => choose(kind, false)}>Start in the middle</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: at === 0 ? 0.45 : 1 }} disabled={at === 0} onClick={() => { setPlay(false); setHop(Math.max(0, at - 1)); }}>Back</button>
<button type='button' style={{ ...btn(false), opacity: done ? 0.45 : 1 }} disabled={done} onClick={() => { setPlay(false); setHop(Math.min(run.hops, at + 1)); }}>Next hop</button>
<button type='button' style={btn(false)} onClick={() => { if (done) setHop(0); setPlay(!play); }}>{play ? 'Pause' : 'Play'}</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{kind === 'grid' && <span data-claude-text-id='say-grid'>Only 24 messages reach a node for the first time. The other 32 bring a value the node already has, because the grid has many paths to each one.</span>}
{kind === 'star' && <span data-claude-text-id='say-star'>One path leads to each node, so no message is wasted. With replies, a star that sends at once needs 48 a broadcast: about 24 an operation in the table below, since half are reads.</span>}
</div>
</div>
</div>;
};
