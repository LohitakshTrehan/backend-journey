const POINTS = [{ x: 1, y: 1 }, { x: 1.6, y: 1.8 }, { x: 2.1, y: 1 }, { x: 1.2, y: 4.6 }, { x: 2, y: 5.2 }, { x: 1.9, y: 4.1 }, { x: 6.8, y: 2.9 }, { x: 7.4, y: 2.2 }, { x: 7.9, y: 3.1 }, { x: 7.2, y: 3.6 }];
const far = (p, c) => (p.x - c.x) ** 2 + (p.y - c.y) ** 2;
const nearest = (p, centers) => { const all = centers.map(c => far(p, c)); return all.indexOf(Math.min(...all)); };
const middle = (list, c) => list.length === 0 ? c : { x: list.reduce((s, p) => s + p.x, 0) / list.length, y: list.reduce((s, p) => s + p.y, 0) / list.length };
const inertia = (centers, who) => POINTS.reduce((s, p, i) => s + far(p, centers.at(who.at(i))), 0);
const run = picks => { let centers = picks.map(n => POINTS.at(n - 1)), who = null; const steps = [{ does: 'start', centers, was: centers, who: null, cost: 0, changed: 0 }];
while (steps.length < 50) { const old = who, next = POINTS.map(p => nearest(p, centers)), changed = old ? next.filter((w, i) => w !== old.at(i)).length : POINTS.length;
if (changed === 0) { steps.push({ does: 'stop', centers, was: centers, who, cost: inertia(centers, who), changed }); return steps; }
who = next; steps.push({ does: 'assign', centers, was: centers, who, cost: inertia(centers, who), changed });
const was = centers; centers = was.map((c, j) => middle(POINTS.filter((p, i) => next.at(i) === j), c)); steps.push({ does: 'move', centers, was, who, cost: inertia(centers, who), changed: 0 }); }
return steps; };
const RUNS = [{ id: 'A', steps: run([1, 2, 7]) }, { id: 'B', steps: run([1, 7, 10]) }];
export default () => {
const [at, setAt] = useState({ id: 'B', n: 3 });
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const mine = RUNS.find(r => r.id === at.id), other = RUNS.find(r => r.id !== at.id), last = mine.steps.length - 1, now = mine.steps.at(at.n), before = mine.steps.at(Math.max(0, at.n - 1));
const X = v => 48 + (v - 0.6) * 50, Y = v => 338 - (v - 0.6) * 50;
const hop = (a, b) => { const dx = X(b.x) - X(a.x), dy = Y(b.y) - Y(a.y), d = Math.hypot(dx, dy); return d < 40 ? null : `M${X(a.x).toFixed(1)} ${Y(a.y).toFixed(1)}L${(X(b.x) - dx * 12 / d).toFixed(1)} ${(Y(b.y) - dy * 12 / d).toFixed(1)}`; };
const square = (c, key, old) => <rect key={key} x={X(c.x) - 9} y={Y(c.y) - 9} width='18' height='18' rx='3' fill={old ? 'none' : accent} fillOpacity='0.16' stroke={old ? edge : accent} strokeWidth={old ? 1.5 : 2} strokeDasharray={old ? '3 3' : 'none'}/>;
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: on ? '5px 11px' : '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const fin = r => r.steps.at(-1).cost.toFixed(2);
return <div>
<svg viewBox='0 0 760 382' role='img' aria-label='k-means always stops, but not always at the best groups' fontSize='13'>
<defs><marker id='km-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>k-means always stops, but not always at the best groups</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Ten made-up points, and three centers, in blue. A line joins each point to its center.</text>
<g data-claude-anchor='map'><rect x='24' y='72' width='424' height='286' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>
{now.who && POINTS.map((p, i) => { const c = now.centers.at(now.who.at(i)); return <path key={i} d={`M${X(p.x)} ${Y(p.y)}L${X(c.x).toFixed(1)} ${Y(c.y).toFixed(1)}`} stroke={quiet} strokeWidth='1.25'/>; })}
{now.does === 'move' && now.was.map((c, j) => square(c, j, true))}
{now.does === 'move' && now.was.map((c, j) => { const d = hop(c, now.centers.at(j)); return d && <path key={j} d={d} fill='none' stroke={quiet} strokeWidth='2.5' markerEnd='url(#km-arrow)'/>; })}
{now.centers.map((c, j) => square(c, j, false))}
{POINTS.map((p, i) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r='4.5' fill={ink}/>)}
{at.id === 'B' && at.n === last && <text data-claude-text-id='one-for-two' x='126' y='225' fill={ink}>one center for two groups</text>}
{at.id === 'B' && at.n === last && <text data-claude-text-id='two-for-one' x='432' y='290' textAnchor='end' fill={ink}>two centers for one group</text>}
{at.id === 'A' && at.n === last && <text data-claude-text-id='one-each' x='432' y='290' textAnchor='end' fill={ink}>one center for each group</text>}</g>
<g data-claude-anchor='history'><text data-claude-text-id='history' x='472' y='90' fontWeight='600' fill={ink}>Inertia after each step</text>
{mine.steps.slice(1).map((s, k) => { const y = 120 + k * 42, cur = k + 1 === at.n; return <g key={k} opacity={k + 1 > at.n ? 0.25 : 1}><text x='472' y={y + 4} fontWeight={cur ? 600 : 400} fill={ink}>{s.does === 'stop' ? `${k + 1}. no point changes: stop` : `${k + 1}. ${s.does}`}</text>{s.does !== 'stop' && <g><rect x='548' y={y - 9} width={(s.cost * 2.9).toFixed(1)} height='18' fill={cur ? accent : tint} stroke={cur ? accent : edge} strokeWidth='1.25'/><text x={556 + s.cost * 2.9} y={y + 4} fontWeight={cur ? 600 : 400} fill={ink}>{s.cost.toFixed(2)}</text></g>}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{now.does === 'start' ? `Start ${at.id}: each center begins on one of the points` : now.does === 'stop' ? `Start ${at.id} stops at inertia ${now.cost.toFixed(2)}; start ${other.id} stops at ${fin(other)}` : now.does === 'assign' ? `Assign: inertia ${now.cost.toFixed(2)}${at.n > 1 ? `, down from ${before.cost.toFixed(2)}` : ''}` : `Move: inertia ${now.cost.toFixed(2)}, down from ${before.cost.toFixed(2)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={at.id === 'A'} style={btn(at.id === 'A', false)} onClick={() => setAt({ id: 'A', n: 0 })}>Start A</button>
<button type='button' aria-pressed={at.id === 'B'} style={{ ...btn(at.id === 'B', false), marginRight: 16 }} onClick={() => setAt({ id: 'B', n: 0 })}>Start B</button>
<button type='button' disabled={at.n === 0} style={btn(false, at.n === 0)} onClick={() => setAt(s => ({ id: s.id, n: Math.max(0, s.n - 1) }))}>Back</button>
<button type='button' disabled={at.n === last} style={btn(false, at.n === last)} onClick={() => setAt(s => ({ id: s.id, n: Math.min(last, s.n + 1) }))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{now.does === 'start' && <span data-claude-text-id='say-start'>No point has a center yet. Next, each one joins the nearest.</span>}
{now.does === 'assign' && at.n === 1 && <span data-claude-text-id='say-assign'>Each point joins its nearest center.</span>}
{now.does === 'assign' && at.n > 1 && <span>{`${now.changed} points are now nearer to another center, so they change.`}</span>}
{now.does === 'move' && <span data-claude-text-id='say-move'>Each center moves to the mean of its points, the spot where their squared distances to it add up to the least.</span>}
{now.does === 'stop' && at.id === 'B' && <span data-claude-text-id='say-stop-b'>Every point already has its nearest center, so nothing changes again. Better groups exist.</span>}
{now.does === 'stop' && at.id === 'A' && <span data-claude-text-id='say-stop-a'>Every point has its nearest center, so nothing changes again. This time each group has its own.</span>}
</div>
</div>
</div>;
};
