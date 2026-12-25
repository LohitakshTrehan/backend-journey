const KEEP = 32, SHOWN = 8;
const first = () => ({ newest: 1330, at: 1325, n: 1, reads: [1325] });
const oldest = s => s.newest - KEEP + 1;
const from = (s, kv) => kv === 'lin' ? s.newest : s.at;
const count = (s, kv) => s.newest - from(s, kv) + 1;
const read = (s, kv, r) => { const got = from(s, kv) + Math.floor(r * count(s, kv)); return { ...s, at: got, n: s.n + 1, reads: [...s.reads, got].slice(-SHOWN) }; };
const others = s => ({ ...s, newest: s.newest + 5 });
const room = s => s.newest + 5 - KEEP + 1 <= s.at;
const own = s => ({ ...s, newest: s.newest + 1, at: s.newest + 1 });
export default () => {
const [s, setS] = useState(first());
const [kv, setKv] = useState('seq');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const W = 22.25, lo = from(s, kv), many = count(s, kv), full = !room(s), fresh = s.n === 1 && s.newest === 1330 && s.at === 1325;
const X = v => 24 + (v - oldest(s)) * W + 9.5;
const cells = Array.from({ length: KEEP }, (_, i) => oldest(s) + i);
const btn = (off, hot) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: hot ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', margin: hot ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 236' role='img' aria-label='seq-kv may give a node an old total, but never one older than its last' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>seq-kv may give a node an old total, but never one older than its last</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each box is a state of the store. Here every add is 1, so totals go up by one. Blue is what n2 may read next.</text>
<g data-claude-anchor='marker'><text x={Math.min(686, Math.max(70, X(s.at)))} y='92' textAnchor='middle' fontWeight='600' fill={ink}>{`n2 is at ${s.at}`}</text><path d={`M${X(s.at) - 6} 100h12l-6 9z`} fill={ink}/></g>
<g data-claude-anchor='states'>{cells.map(v => <rect key={v} x={X(v) - 9.5} y='114' width='19' height='36' rx='4' fill={v >= lo ? accent : tint} fillOpacity={v >= lo ? 0.16 : 1} stroke={v >= lo ? accent : edge} strokeWidth={v >= lo ? 2 : 1.25}/>)}</g>
<g data-claude-anchor='ends'><text x='24' y='170' fontSize='12' fill={quiet}>{kv === 'seq' ? `${oldest(s)}, the oldest kept` : `${oldest(s)}`}</text><text x='736' y='170' textAnchor='end' fontSize='12' fill={quiet}>{`${s.newest}, the newest`}</text></g>
<g data-claude-anchor='reads'><text x='24' y='208' fill={ink}>{`${s.n > SHOWN ? `n2's last ${SHOWN} of ${s.n} reads` : `n2's reads so far`}:  ${s.reads.join(', ')}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{many === 1 ? `n2's next read can only return ${s.newest}` : `n2's next read may return ${many === 2 ? 'either' : 'any'} of ${many} totals`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={kv === 'seq'} style={btn(false, kv === 'seq')} onClick={() => setKv('seq')}>seq-kv</button>
<button type='button' aria-pressed={kv === 'lin'} style={btn(false, kv === 'lin')} onClick={() => setKv('lin')}>lin-kv</button>
<button type='button' style={{ ...btn(false, false), marginLeft: 16 }} onClick={() => setS(p => read(p, kv, Math.random()))}>n2 reads</button>
<button type='button' disabled={full} style={btn(full, false)} onClick={() => setS(p => room(p) ? others(p) : p)}>5 adds by others</button>
<button type='button' style={btn(false, false)} onClick={() => setS(own)}>n2 adds 1</button>
<button type='button' disabled={fresh} style={btn(fresh, false)} onClick={() => setS(first())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{kv === 'lin' && full && <span data-claude-text-id='say-lin-far'>However far behind n2 is, lin-kv answers it from the newest state. The adds stop here only because this strip has room for 32 states: press n2 reads to go on.</span>}
{kv === 'lin' && !full && <span data-claude-text-id='say-lin'>lin-kv answers every operation from the newest state, so any node's next read counts every add that has finished.</span>}
{kv === 'seq' && full && <span data-claude-text-id='say-far'>The store keeps only its last 32 states, and n2 is almost that far behind. Let it read before the others add more.</span>}
{kv === 'seq' && !full && many > 1 && <span data-claude-text-id='say-many'>The store picks one of the blue states at random. n2 can stand still or jump ahead, but never go back.</span>}
{kv === 'seq' && !full && many === 1 && <span data-claude-text-id='say-one'>n2 has caught up. That lasts until another node adds.</span>}
</div>
</div>
</div>;
};
