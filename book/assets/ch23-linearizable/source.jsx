const opsFor = (alice, bob, when) => [{ id: 'write', s: 1, e: 7, v: 'final', w: true }, { id: 'alice', s: 2, e: 4.2, v: alice }, { id: 'bob', v: bob, ...(when === 'during' ? { s: 3.2, e: 5.2 } : when === 'after' ? { s: 4.8, e: 6.4 } : { s: 7.5, e: 8.9 }) }];
const orders = list => list.length === 0 ? [[]] : list.flatMap(x => orders(list.filter(y => y !== x)).map(rest => [x, ...rest]));
const keepsTime = order => order.every((x, i) => order.slice(i + 1).every(y => y.e >= x.s));
const keepsValues = order => { let now = 'playing'; return order.every(o => { if (o.w) now = o.v; return o.v === now; }); };
const explain = ops => orders(ops).find(o => keepsTime(o) && keepsValues(o));
const instants = order => order.reduce((list, o) => [...list, { id: o.id, n: list.length + 1, t: Math.max(o.s + 0.2, list.length > 0 ? list.at(-1).t + 0.3 : 0) }], []);
const breaks = (alice, bob, when) => ({ one: when === 'done' && bob === 'playing', two: when !== 'during' && alice === 'final' && bob === 'playing' });
export default () => {
const [alice, setAlice] = useState('final');
const [bob, setBob] = useState('playing');
const [when, setWhen] = useState('after');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const ops = opsFor(alice, bob, when), order = explain(ops), wrong = breaks(alice, bob, when), dots = order ? instants(order) : [], b = ops.at(2);
const X = t => 136 + (t - 1) * 74, Y = id => id === 'write' ? 80 : id === 'alice' ? 136 : 192;
const bar = (o, red) => <g key={o.id}><rect x={X(o.s)} y={Y(o.id)} width={X(o.e) - X(o.s)} height='36' rx='8' fill={red ? bad : tint} fillOpacity={red ? 0.14 : 1} stroke={red ? bad : edge} strokeWidth={red ? 2 : 1.25}/><text x={o.w ? X(o.e) - 12 : (X(o.s) + X(o.e)) / 2} y={Y(o.id) + 22} textAnchor={o.w ? 'end' : 'middle'} fontWeight='600' fill={ink}>{o.w ? 'writes final' : o.v}</text></g>;
const guide = (t, y) => <path d={when === 'during' ? `M${X(t)} ${y}V192M${X(t)} 228V238` : `M${X(t)} ${y}V238`} fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='4 4'/>;
const btn = hot => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: hot ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', margin: hot ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 300' role='img' aria-label='Once Alice has the final score, nobody who asks later may be told the old one' fontSize='13'>
<defs><marker id='lin-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Once Alice has the final score, nobody who asks later may be told the old one</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A bar runs from request to response. Only the order matters, not the length.</text>
<g data-claude-anchor='names'><text data-claude-text-id='write' x='24' y='102' fontWeight='600' fill={ink}>The write</text><text data-claude-text-id='alice' x='24' y='158' fontWeight='600' fill={ink}>Alice reads</text><text data-claude-text-id='bob' x='24' y='214' fontWeight='600' fill={ink}>Bob reads</text></g>
<g data-claude-anchor='guides'>{when !== 'done' && guide(4.2, 172)}{when === 'done' && guide(7, 116)}{wrong.one && wrong.two && guide(4.2, 172)}{(when !== 'done' || (wrong.one && wrong.two)) && <text data-claude-text-id='alice-has' x={X(4.2)} y='252' textAnchor='middle' fontSize='12' fill={quiet}>Alice has her answer</text>}{when === 'done' && <text data-claude-text-id='write-done' x={X(7)} y='252' textAnchor='middle' fontSize='12' fill={quiet}>the write is done</text>}</g>
<g data-claude-anchor='operations'>{ops.map(o => bar(o, o.id === 'bob' && !order))}{!order && <text data-claude-text-id='too-old' x={(X(b.s) + X(b.e)) / 2} y='252' textAnchor='middle' fontWeight='600' fill={ink}>too old</text>}</g>
<g data-claude-anchor='instants'>{dots.map(d => <g key={d.id}><circle cx={X(d.t)} cy={Y(d.id) + 18} r='10' fill={accent}/><text x={X(d.t)} y={Y(d.id) + 22} textAnchor='middle' fontSize='12' fontWeight='600' fill={page}>{d.n}</text></g>)}</g>
<g data-claude-anchor='time'><path d='M136 274H690' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#lin-arrow)'/><text data-claude-text-id='time' x='700' y='278' fontSize='12' fill={quiet}>time</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{order ? 'Linearizable: one order explains every answer' : `Not linearizable: it breaks ${wrong.one && wrong.two ? 'both rules' : wrong.one ? 'the first rule' : 'the second rule'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13 }}>
<span>Alice got:</span>
<button type='button' aria-label='Alice got playing' aria-pressed={alice === 'playing'} style={btn(alice === 'playing')} onClick={() => setAlice('playing')}>playing</button>
<button type='button' aria-label='Alice got final' aria-pressed={alice === 'final'} style={btn(alice === 'final')} onClick={() => setAlice('final')}>final</button>
<span style={{ marginLeft: 16 }}>Bob got:</span>
<button type='button' aria-label='Bob got playing' aria-pressed={bob === 'playing'} style={btn(bob === 'playing')} onClick={() => setBob('playing')}>playing</button>
<button type='button' aria-label='Bob got final' aria-pressed={bob === 'final'} style={btn(bob === 'final')} onClick={() => setBob('final')}>final</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13, marginTop: 8 }}>
<span>Bob asks:</span>
<button type='button' aria-pressed={when === 'during'} style={btn(when === 'during')} onClick={() => setWhen('during')}>while Alice waits</button>
<button type='button' aria-pressed={when === 'after'} style={btn(when === 'after')} onClick={() => setWhen('after')}>after her answer</button>
<button type='button' aria-pressed={when === 'done'} style={btn(when === 'done')} onClick={() => setWhen('done')}>after the write is done</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{wrong.two && !wrong.one && <span data-claude-text-id='say-two'>Alice had the new score before Bob asked. So the write had already taken effect, even though it's still in progress.</span>}
{wrong.one && !wrong.two && <span data-claude-text-id='say-one'>The write had finished before Bob asked, so nobody who asks from then on may be told the old score.</span>}
{wrong.one && wrong.two && <span data-claude-text-id='say-both'>The write had finished, and Alice had already seen its score. Either one alone rules out Bob's answer.</span>}
{order && when === 'during' && alice === 'final' && bob === 'playing' && <span data-claude-text-id='say-overlap'>Bob asked before Alice had her answer, so his read may have come first, although his answer arrived later than hers.</span>}
{order && !(when === 'during' && alice === 'final' && bob === 'playing') && <span data-claude-text-id='say-fine'>Each number marks an instant when that operation could have taken effect. In that order, both reads got the right answer.</span>}
</div>
</div>
</div>;
};
