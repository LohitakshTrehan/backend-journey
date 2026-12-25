const LANES = ['P1', 'P2', 'C1', 'C2'];
const LAST = 6;
const START = [
{ row: 1, who: 'P2', say: 'full: sleeps 1st', sleep: 2 },
{ row: 1, who: 'P1', say: 'full: sleeps 2nd', sleep: 4 },
{ row: 2, who: 'C1', say: 'takes, signals', wakes: 'P2' },
{ row: 2, who: 'C2', say: 'waits for lock', lock: true },
{ row: 3, who: 'P2', say: 'waits for lock', lock: true }];
const ONE = [...START,
{ row: 3, who: 'C2', say: 'empty: sleeps', sleep: 7 },
{ row: 4, who: 'P2', say: 'puts, signals', wakes: 'P1', hot: true },
{ row: 5, who: 'P1', say: 'full: sleeps', sleep: 7 }];
const TWO = [...START.filter(e => e.who !== 'P1'), { row: 1, who: 'P1', say: 'full: sleeps 2nd', sleep: 5 },
{ row: 3, who: 'C2', say: 'empty: sleeps', sleep: 4 },
{ row: 4, who: 'P2', say: 'puts, signals', wakes: 'C2', hot: true },
{ row: 5, who: 'C2', say: 'takes, signals', wakes: 'P1' },
{ row: 6, who: 'P1', say: 'puts, signals' }];
const eventsOf = two => two ? TWO : ONE;
const itemsAt = (two, step) => eventsOf(two).filter(e => e.row <= step).reduce((n, e) => n + (e.say.startsWith('puts') ? 1 : e.say.startsWith('takes') ? -1 : 0), 1);
const asleepAt = (two, step) => LANES.filter(w => eventsOf(two).some(e => e.who === w && e.sleep && e.row <= step && e.sleep > step));
export default () => {
const [two, setTwo] = useState(false);
const [step, setStep] = useState(LAST);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const W = 118, H = 32, X = w => 48 + LANES.indexOf(w) * 148, Y = r => 98 + (r - 1) * 44;
const list = eventsOf(two), asleep = asleepAt(two, step), stuck = !two && step === LAST;
const end = e => Math.min(e.sleep, LAST, step >= e.row ? Math.max(step, e.row) : LAST);
const lost = e => stuck && e.sleep > LAST;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 376' role='img' aria-label='With one condition, a signal can wake the wrong thread, and then it is gone' fontSize='13'>
<defs><marker id='signal-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>With one condition, a signal can wake the wrong thread, and then it's gone</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Room for one item. Time runs down. Grey: asleep. Dashed: awake, waiting for the lock. Arrow: a signal.</text>
<text data-claude-text-id='p1' x={X('P1')} y='84' fontWeight='600' fill={ink}>P1 puts</text><text data-claude-text-id='p2' x={X('P2')} y='84' fontWeight='600' fill={ink}>P2 puts</text><text data-claude-text-id='c1' x={X('C1')} y='84' fontWeight='600' fill={ink}>C1 takes</text><text data-claude-text-id='c2' x={X('C2')} y='84' fontWeight='600' fill={ink}>C2 takes</text><text data-claude-text-id='queue' x='648' y='84' fontWeight='600' fill={ink}>The queue</text>
<g data-claude-anchor='rows'>{[1, 2, 3, 4, 5, 6].map(r => <g key={r} opacity={step >= r ? 1 : 0.25}><text x='24' y={Y(r) + 21} fontSize='12' fill={quiet}>{r}</text><rect x='648' y={Y(r)} width='88' height={H} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x='692' y={Y(r) + 21} textAnchor='middle' fontWeight={itemsAt(two, r) > 0 ? 600 : 400} fill={itemsAt(two, r) > 0 ? ink : quiet}>{itemsAt(two, r) > 0 ? 'one item' : 'empty'}</text></g>)}</g>
<g data-claude-anchor='asleep-later' opacity='0.25'>{list.filter(e => e.sleep && end(e) < Math.min(e.sleep, LAST)).map(e => <rect key={`${two}${e.who}${e.row}`} x={X(e.who)} y={Y(e.row)} width={W} height={(Math.min(e.sleep, LAST) - e.row) * 44 + (e.sleep <= LAST ? 24 : H)} rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/>)}</g>
<g data-claude-anchor='threads'>{list.map(e => <g key={`${two}${e.who}${e.row}`} opacity={step >= e.row ? 1 : 0.25}><rect x={X(e.who)} y={Y(e.row)} width={W} height={e.sleep ? (end(e) - e.row) * 44 + (e.sleep <= LAST && end(e) === e.sleep ? 24 : H) : H} rx='8' fill={lost(e) ? bad : e.sleep ? tint : e.hot ? accent : 'none'} fillOpacity={lost(e) || e.hot ? 0.12 : 1} stroke={lost(e) ? bad : e.hot ? accent : edge} strokeWidth={lost(e) || e.hot ? 2 : 1.25} strokeDasharray={e.lock ? '4 4' : 'none'}/><text x={X(e.who) + 11} y={Y(e.row) + 21} fontSize='12' fontWeight={e.hot ? 600 : 400} fill={e.lock ? quiet : ink}>{e.say}</text></g>)}</g>
<g data-claude-anchor='signals'>{list.filter(e => e.wakes).map(e => { const left = X(e.wakes) < X(e.who); return <path key={`${two}${e.row}`} opacity={step >= e.row ? 1 : 0.25} d={`M${left ? X(e.who) - 2 : X(e.who) + W + 2} ${Y(e.row) + 16}H${left ? X(e.wakes) + W + 2 : X(e.wakes) - 2}`} fill='none' stroke={quiet} strokeWidth='1.75' markerEnd='url(#signal-arrow)'/>; })}</g>
{stuck && <g data-claude-anchor='stuck'><text data-claude-text-id='stuck-p1' x={X('P1') + 11} y={Y(6) + 21} fontSize='12' fontWeight='600' fill={bad}>stuck</text><text data-claude-text-id='stuck-c2' x={X('C2') + 11} y={Y(6) + 21} fontSize='12' fontWeight='600' fill={bad}>stuck</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{stuck ? 'Stuck: an item is waiting, and C2, who came for one, sleeps' : two && step === LAST ? 'Done: every thread that slept was woken when it could go on' : `After step ${step}: ${itemsAt(two, step) > 0 ? 'one item' : 'no item'}, and ${asleep.length > 0 ? `${asleep.join(' and ')} asleep` : 'nobody asleep'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!two} style={btn(!two)} onClick={() => setTwo(false)}>One condition</button>
<button type='button' aria-pressed={two} style={btn(two)} onClick={() => setTwo(true)}>Two conditions</button>
<button type='button' disabled={step === 1} style={{ ...btn(false), marginLeft: 12, opacity: step === 1 ? 0.45 : 1 }} onClick={() => setStep(n => Math.max(1, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={{ ...btn(false), opacity: step === LAST ? 0.45 : 1 }} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>The queue is full, so both producers sleep, P2 first. A signal wakes whoever has slept longest on its condition.</span>}
{step === 2 && <span data-claude-text-id='say-2'>C1 takes the item and signals, so P2 wakes. But C2 was already waiting for the lock, so C2 gets it next.</span>}
{step === 3 && <span data-claude-text-id='say-3'>C2 finds the queue empty and goes to sleep, which gives the lock to P2.</span>}
{step === 4 && !two && <span data-claude-text-id='say-4-one'>P2 puts its item, and its signal is meant for C2. But P1 sleeps on the same condition, and has slept longer, so P1 wakes.</span>}
{step === 4 && two && <span data-claude-text-id='say-4-two'>P2 puts its item and signals notEmpty, where only consumers sleep. C2 wakes.</span>}
{step === 5 && !two && <span data-claude-text-id='say-5-one'>P1 finds the queue full and goes back to sleep. The signal is used up, and C2 never heard of it.</span>}
{step === 5 && two && <span data-claude-text-id='say-5-two'>C2 takes the item and signals notFull, where only producers sleep. P1 wakes.</span>}
{step === 6 && !two && <span data-claude-text-id='say-6-one'>C1 and P2 have finished, so none of these four will signal again. Step 4 was the wrong turn.</span>}
{step === 6 && two && <span data-claude-text-id='say-6-two'>P1 puts its item. Its signal finds nobody asleep, and all four threads have finished.</span>}
</div>
</div>
</div>;
};
