const first = { n: 5, a: { did: 0, has: 0 }, b: { did: 0, has: 0 }, rows: [] };
const move = (s, who) => {
  const me = who === 'A' ? s.a : s.b;
  const has = me.did === 0 ? s.n : me.did === 1 ? me.has + 1 : me.has;
  const n = me.did === 2 ? me.has : s.n, now = { did: me.did + 1, has };
  return { n, a: who === 'A' ? now : s.a, b: who === 'B' ? now : s.b, rows: [...s.rows, { who, step: me.did, has, n }] };
};
const play = order => order.reduce(move, first);
const inTurn = order => { const lead = order.filter(w => w === order.at(0)); return lead.length < 3 ? lead : [...lead, ...order.filter(w => w !== order.at(0))]; };
const blocked = (s, who, mutex) => { const me = who === 'A' ? s.a : s.b, they = who === 'A' ? s.b : s.a; return me.did === 3 || (mutex && they.did > 0 && they.did < 3); };
export default () => {
const [g, setG] = useState({ order: ['A', 'B', 'A', 'B', 'A', 'B'], mutex: false, was: null });
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const s = play(g.order), count = s.rows.length, done = count === 6, lost = done && s.n === 6;
const reads = s.rows.filter(r => r.step === 0).map(r => r.has), doomed = !done && reads.length === 2 && reads.at(1) === 5;
const lead = g.order.at(0), held = Math.min(3, count), holder = g.mutex ? (s.a.did > 0 && s.a.did < 3 ? 'A' : s.b.did > 0 && s.b.did < 3 ? 'B' : '') : '';
const Y = i => 134 + i * 38, other = who => who === 'A' ? 'B' : 'A';
const says = (r, i) => r.step === 0 ? (g.mutex ? `locks, then reads ${r.has}` : `reads ${r.has}`) : r.step === 1 ? `adds 1, has ${r.has}` : lost && i === 5 ? `writes ${r.has}: ${other(r.who)}'s increment is lost` : g.mutex ? `writes ${r.has}, then unlocks` : `writes ${r.has}`;
const step = who => setG(o => ({ order: [...o.order, who], mutex: o.mutex, was: null }));
const lockOn = () => setG(o => o.mutex ? o : { order: inTurn(o.order), mutex: true, was: o.order });
const lockOff = () => setG(o => o.mutex ? { order: o.was ?? o.order, mutex: false, was: null } : o);
const btn = (off, on) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, margin: on ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const offA = blocked(s, 'A', g.mutex), offB = blocked(s, 'B', g.mutex);
return <div>
<svg viewBox='0 0 760 380' role='img' aria-label='Two increments can add up to one, unless a lock keeps them apart' fontSize='13'>
<defs><marker id='counter-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two increments can add up to one, unless a lock keeps them apart</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>n++ is three steps: read, add, write. One step to a row, in the order they ran, with n in the middle.</text>
<g data-claude-anchor='heads'><text data-claude-text-id='head-a' x='178' y='88' textAnchor='middle' fontWeight='600' fill={ink}>Goroutine A</text><text data-claude-text-id='head-n' x='392' y='88' textAnchor='middle' fontWeight='600' fill={ink}>n, shared</text><text data-claude-text-id='head-b' x='606' y='88' textAnchor='middle' fontWeight='600' fill={ink}>Goroutine B</text></g>
<g data-claude-anchor='start'><rect x='352' y='98' width='80' height='28' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='start-n' x='392' y='117' textAnchor='middle' fill={ink}>5</text></g>
{g.mutex && held > 0 && <g data-claude-anchor='waiting'><rect x={lead === 'A' ? 476 : 48} y={Y(0)} width='260' height={30 + (held - 1) * 38} rx='8' fill={tint}/><text x={lead === 'A' ? 606 : 178} y={Y(0) + (30 + (held - 1) * 38) / 2 + 5} textAnchor='middle' fill={ink}>{held < 3 ? 'waiting for the lock' : 'waited for the lock'}</text></g>}
<g data-claude-anchor='steps'>{[0, 1, 2, 3, 4, 5].map(i => <text key={i} x='24' y={Y(i) + 20} fontSize='12' fill={quiet} opacity={i < count ? 1 : 0.45}>{i + 1}</text>)}
{s.rows.map((r, i) => { const left = r.who === 'A', x = left ? 48 : 476, wrong = lost && i === 5, wrote = r.step === 2, col = wrong ? bad : accent, m = Y(i) + 15; return <g key={i}><rect x={x} y={Y(i)} width='260' height='30' rx='8' fill={wrong ? bad : 'none'} fillOpacity='0.12' stroke={wrong ? bad : edge} strokeWidth={wrong ? 2 : 1.25}/><text x={x + 14} y={m + 5} fontWeight={wrong ? 600 : 400} fill={ink}>{says(r, i)}</text>
{wrote && <rect x='352' y={Y(i)} width='80' height='30' rx='8' fill={col} fillOpacity='0.14' stroke={col} strokeWidth='2'/>}<text x='392' y={m + 5} textAnchor='middle' fontWeight={wrote ? 600 : 400} fill={wrote ? ink : quiet}>{r.n}</text>
{r.step === 0 && <path d={left ? `M376 ${m}H310` : `M408 ${m}H474`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#counter-arrow)'/>}{wrote && <path d={left ? `M308 ${m}H349` : `M476 ${m}H435`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#counter-arrow)'/>}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{done ? `n is ${s.n} after two increments: ${lost ? 'one is lost' : 'both counted'}` : `n is ${s.n}, after ${count} of 6 steps`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={offA} style={btn(offA, false)} onClick={() => step('A')}>A's next step</button>
<button type='button' disabled={offB} style={btn(offB, false)} onClick={() => step('B')}>B's next step</button>
<button type='button' disabled={count === 0} style={btn(count === 0, false)} onClick={() => setG(o => ({ order: [], mutex: o.mutex, was: null }))}>Start again</button>
<button type='button' aria-pressed={!g.mutex} style={{ ...btn(false, !g.mutex), margin: g.mutex ? '1px 1px 1px 17px' : '0 0 0 16px' }} onClick={lockOff}>No lock</button>
<button type='button' aria-pressed={g.mutex} style={btn(false, g.mutex)} onClick={lockOn}>With a mutex</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{lost && <span data-claude-text-id='say-lost'>Both goroutines read 5 before either one wrote, so both wrote 6.</span>}
{done && !lost && !g.mutex && <span data-claude-text-id='say-lucky'>One goroutine wrote before the other one read. Only 2 of the 20 possible orders do that, but in a real run they are by far the most common, so the bug hides.</span>}
{done && g.mutex && <span data-claude-text-id='say-mutex'>With the mutex, the second goroutine can't read n until the first has written it. Whoever goes first, n ends at 7.</span>}
{doomed && <span data-claude-text-id='say-doomed'>Both read 5, so each writes 6. Whatever runs next, one increment is lost.</span>}
{holder !== '' && <span>{holder === lead ? `${holder} holds the lock until it has written n. ${other(holder)} waits, so it can't read the old value.` : `${holder} holds the lock now. It read ${s.n}, the value ${lead} wrote, so no increment is lost.`}</span>}
{g.mutex && !done && count > 0 && holder === '' && <span>{`${lead} has unlocked. Now ${other(lead)} can take the lock, and it will read ${s.n}.`}</span>}
{!g.mutex && !done && !doomed && count > 0 && <span data-claude-text-id='say-safe'>So far, nothing is lost.</span>}
{count === 0 && g.mutex && <span data-claude-text-id='say-start-lock'>Take a step with either goroutine. Whoever goes first takes the lock.</span>}
{count === 0 && !g.mutex && <span data-claude-text-id='say-start'>Take a step with either goroutine, in any order you like.</span>}
</div>
</div>
</div>;
};
