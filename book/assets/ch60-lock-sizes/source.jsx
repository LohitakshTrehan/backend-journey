const BUYERS = [{ who: 'Alice', show: 'matinee', seats: ['A1', 'A2'], note: '' }, { who: 'Bob', show: 'matinee', seats: ['A2', 'A1'], note: '' }, { who: 'Carol', show: 'matinee', seats: ['B5'], note: ', though nobody else wants B5' }, { who: 'Dan', show: 'evening', seats: ['A1'], note: ', who is at another show' }];
const WAYS = [{ id: 'one', button: 'One lock' }, { id: 'show', button: 'One per show' }, { id: 'asked', button: 'One per seat, as asked' }, { id: 'sorted', button: 'One per seat, sorted' }];
const perSeat = way => way === 'asked' || way === 'sorted';
const need = (way, b) => way === 'one' ? ['all'] : way === 'show' ? [b.show] : (way === 'sorted' ? [...b.seats].sort() : b.seats).map(s => `${b.show} ${s}`);
const tryNext = (all, who) => { const b = all.find(x => x.who === who), next = b.need.at(b.has.length); return next && !all.some(x => x.has.includes(next)) ? all.map(x => x.who === who ? { ...x, has: [...x.has, next] } : x) : all; };
const settle = way => [...BUYERS, ...BUYERS].reduce((all, b) => tryNext(all, b.who), BUYERS.map(b => ({ ...b, need: need(way, b), has: [] })));
const ahead = (all, b) => { const next = b.need.at(b.has.length); return next ? all.find(x => x.has.includes(next)) : null; };
const stateOf = (all, b) => { const other = ahead(all, b), back = other && ahead(all, other); return !other ? 'runs' : back && back.who === b.who ? 'stuck' : 'waits'; };
const seatOf = lock => lock.split(' ').at(1);
const sayOf = (way, all, b) => { const other = ahead(all, b); if (!perSeat(way)) return other ? `waits for ${other.who}${b.note}` : way === 'one' ? 'has the only lock' : `has the ${b.show}'s lock`; return other ? `waits for ${other.who}` : b.has.length > 1 ? 'has the locks of both seats' : `has ${seatOf(b.has.at(0))}'s lock`; };
export default () => {
const [way, setWay] = useState('show');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const all = settle(way), count = s => all.filter(b => stateOf(all, b) === s).length, runs = count('runs'), waits = count('waits'), stuck = count('stuck');
const owner = lock => all.find(b => b.has.includes(lock));
const tone = b => stateOf(all, b) === 'stuck' ? bad : accent;
const buyer = (b, i) => { const s = stateOf(all, b), y = 88 + i * 65; return <g key={b.who} data-claude-anchor={`buyer-${b.who}`}><rect x='24' y={y} width='330' height='55' rx='8' fill={s === 'waits' ? tint : tone(b)} fillOpacity={s === 'waits' ? 1 : 0.12} stroke={s === 'waits' ? edge : tone(b)} strokeWidth={s === 'waits' ? 1.25 : 2}/><text x='40' y={y + 23} fontWeight='600' fill={ink}>{b.who}</text><text x='86' y={y + 23} fill={ink}>{`${b.show}, ${b.seats.join(' and ')}`}</text><text x='338' y={y + 23} textAnchor='end' fontWeight='600' fill={ink}>{s}</text><text x='40' y={y + 42} fontSize='12' fill={ink}>{sayOf(way, all, b)}</text></g>; };
const seat = (show, row, k, y) => { const name = `${row}${k + 1}`, x = 397 + k * 66, wanted = BUYERS.some(b => b.show === show && b.seats.includes(name)), has = owner(`${show} ${name}`); return <g key={name}><rect x={x} y={y} width='58' height='40' rx='8' fill={has ? tone(has) : 'none'} fillOpacity='0.12' stroke={has ? tone(has) : edge} strokeWidth={has ? 2 : 1.25} strokeOpacity={wanted ? 1 : 0.5}/>{wanted && <text x={x + 29} y={has ? y + 17 : y + 25} textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>{name}</text>}{has && <text x={x + 29} y={y + 32} textAnchor='middle' fontSize='12' fill={ink}>{stateOf(all, has) === 'stuck' ? 'locked' : has.who}</text>}</g>; };
const seats = (show, row, y) => [0, 1, 2, 3, 4].map(k => seat(show, row, k, y));
const panel = (show, y, h) => { const has = owner(show); return <g><rect x='388' y={y} width='340' height={h} rx='8' fill={has ? accent : 'none'} fillOpacity='0.12' stroke={has ? accent : edge} strokeWidth={has ? 2 : 1.25}/>{has && <text x='712' y={y + 22} textAnchor='end' fontSize='12' fill={ink}>{`${has.who} has the lock`}</text>}</g>; };
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='Smaller locks make fewer buyers wait, but taking several can deadlock' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Smaller locks make fewer buyers wait, but taking several can deadlock</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Four buyers ask at the same moment. On the right, a colored outline is a lock that someone has.</text>
<g data-claude-anchor='buyers'>{all.map(buyer)}</g>
{way === 'one' && <g data-claude-anchor='one-lock'><rect x='380' y='80' width='356' height='266' rx='10' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/><text data-claude-text-id='one-lock' x='558' y='242' textAnchor='middle' fontSize='12' fill={ink}>one lock for both shows, and Alice has it</text></g>}
<g data-claude-anchor='matinee'>{panel('matinee', 88, 134)}<text data-claude-text-id='matinee' x='404' y='110' fontWeight='600' fill={ink}>Matinee</text>{seats('matinee', 'A', 122)}{seats('matinee', 'B', 170)}</g>
<g data-claude-anchor='evening'>{panel('evening', 252, 86)}<text data-claude-text-id='evening' x='404' y='274' fontWeight='600' fill={ink}>Evening</text>{seats('evening', 'A', 286)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{stuck > 0 ? `${runs} run, ${stuck} are stuck for good: a deadlock` : `${runs} ${runs === 1 ? 'runs' : 'run'}, ${waits} ${waits === 1 ? 'waits' : 'wait'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === way} style={btn(w.id === way)} onClick={() => setWay(w.id)}>{w.button}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{way === 'one' && <span data-claude-text-id='say-one'>Carol wants another seat, and Dan another show. With one lock, they still wait in the same line.</span>}
{way === 'show' && <span data-claude-text-id='say-show'>Dan's show has a lock of its own. Carol still waits for Alice, who never asked for Carol's seat.</span>}
{way === 'asked' && <span data-claude-text-id='say-asked'>With unlucky timing, Alice waits for Bob while Bob waits for Alice, and neither ever finishes. Check 2 asks why.</span>}
{way === 'sorted' && <span data-claude-text-id='say-sorted'>Every buyer takes the locks in the same order, so nobody gets stuck. Bob only waits until Alice is done.</span>}
</div>
</div>
</div>;
};
