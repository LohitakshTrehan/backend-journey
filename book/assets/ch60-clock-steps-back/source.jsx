const LAST = 6;
const clockAt = step => step < 2 ? 0 : step < 4 ? 10 : 5;
const timeAt = (trust, step) => trust ? clockAt(step) : Math.max(...Array.from({ length: step }, (_, i) => clockAt(i + 1)));
const fate = (who, trust, step) => { const alice = who === 'Alice', end = alice ? 10 : 20, asks = alice ? 5 : 6; if (step < (alice ? 1 : 3)) return 'later'; if (step >= asks) return timeAt(trust, asks) < end ? 'booked' : 'refused'; return timeAt(trust, step) < end ? 'held' : 'expired'; };
const owners = (trust, step) => ['Alice', 'Bob'].filter(who => fate(who, trust, step) === 'booked');
const hhmm = t => `18:${String(t).padStart(2, '0')}`;
const wordsOf = (who, trust, step) => { const f = fate(who, trust, step); return f === 'later' ? '' : f === 'booked' ? `booked at ${hhmm(timeAt(trust, step))}` : f === 'refused' ? 'refused: expired' : f === 'expired' ? 'expired' : who === 'Alice' && step > 3 ? 'good again' : `held, to ${who === 'Alice' ? '18:10' : '18:20'}`; };
export default () => {
const [trust, setTrust] = useState(true);
const [step, setStep] = useState(LAST);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = t => 150 + t * 27, time = timeAt(trust, step), twice = owners(trust, step).length > 1;
const bar = (who, from, y) => { const f = fate(who, trust, step), over = f === 'expired' || f === 'refused', wrong = twice || (who === 'Alice' && step > 3 && !over), c = wrong ? bad : accent; return <g opacity={f === 'later' ? 0.25 : 1}><rect x={X(from)} y={y} width='270' height='38' rx='8' fill={over || f === 'later' ? tint : c} fillOpacity={over || f === 'later' ? 1 : 0.12} stroke={over || f === 'later' ? edge : c} strokeWidth={over || f === 'later' ? 1.25 : 2}/><text x={X(from) + 14} y={y + 24} fontWeight={f === 'booked' ? 600 : 400} fill={ink}>{wordsOf(who, trust, step)}</text></g>; };
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = o => setTrust(o);
return <div>
<svg viewBox='0 0 760 316' role='img' aria-label='If the clock steps back, an expired hold can come back to life' fontSize='13'>
<defs><marker id='stepback-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>If the clock steps back, an expired hold can come back to life</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One seat, A1. A bar runs from when a hold is made to its end. The blue line is the time the system goes by.</text>
<g data-claude-anchor='clock'><text data-claude-text-id='clock' x='24' y='98' fontWeight='600' fill={ink}>The clock</text><circle cx={X(0)} cy='92' r='4' fill={quiet}/><g opacity={step > 1 ? 1 : 0.25}><path d={`M${X(0)} 92H${X(10)}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#stepback-arrow)'/></g><g opacity={step > 3 ? 1 : 0.25}><path d={`M${X(10)} 92v20H${X(5)}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#stepback-arrow)'/><text data-claude-text-id='set-back' x={X(10) + 14} y='106' fontSize='12' fill={ink}>set back to 18:05</text></g></g>
<g data-claude-anchor='alice'><text data-claude-text-id='alice' x='24' y='160' fontWeight='600' fill={ink}>Alice's hold</text>{bar('Alice', 0, 136)}</g>
<g data-claude-anchor='bob'><text data-claude-text-id='bob' x='24' y='210' fontWeight='600' fill={ink}>Bob's hold</text>{bar('Bob', 10, 186)}</g>
<g data-claude-anchor='axis' fontSize='12'><path d={`M${X(0)} 242H${X(20)}`} stroke={edge} strokeWidth='1.25'/><path d={[0, 5, 10, 15, 20].map(t => `M${X(t)} 242v5`).join('')} stroke={edge} strokeWidth='1.25'/>{[0, 5, 10, 15, 20].map(t => <text key={t} x={X(t)} y='264' textAnchor='middle' fill={quiet}>{hhmm(t)}</text>)}</g>
<g data-claude-anchor='now'><path d={`M${X(time)} 126V247`} stroke={accent} strokeWidth='2'/><text x={Math.max(X(time), 100)} y='288' textAnchor='middle' fill={ink}>{`the system goes by ${hhmm(time)}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 1 && <span data-claude-text-id='is-1'>18:00: Alice holds A1</span>}{step === 2 && <span data-claude-text-id='is-2'>18:10: Alice's time is up, and A1 is free</span>}{step === 3 && <span data-claude-text-id='is-3'>18:10: Bob holds A1</span>}{step === 4 && <span data-claude-text-id='is-4'>The machine's clock is set back to 18:05</span>}{step === 5 && trust && <span data-claude-text-id='is-5-trust'>Alice confirms, and gets the seat that Bob holds</span>}{step === 5 && !trust && <span data-claude-text-id='is-5-never'>Alice confirms, and is refused</span>}{step === 6 && trust && <span data-claude-text-id='is-6-trust'>Bob confirms too: A1 is booked twice</span>}{step === 6 && !trust && <span data-claude-text-id='is-6-never'>Bob confirms: A1 is booked once</span>}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={trust} style={btn(trust)} onClick={() => pick(true)}>Trust the clock</button>
<button type='button' aria-pressed={!trust} style={btn(!trust)} onClick={() => pick(false)}>Never go back</button>
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={step === 1} style={{ ...btn(false), opacity: step === 1 ? 0.45 : 1 }} onClick={() => setStep(n => Math.max(1, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={{ ...btn(false), opacity: step === LAST ? 0.45 : 1 }} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>The hold stores when it ends, 18:10. Every later check compares that with the time.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Nothing runs at 18:10. The next check sees that the hold has ended, and treats the seat as free.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Alice's hold has expired, so it isn't in the way. So far, both rules agree.</span>}
{step === 4 && trust && <span data-claude-text-id='say-4-trust'>By this clock it isn't 18:10 yet. Alice's hold is good again, while Bob's still holds the seat.</span>}
{step === 4 && !trust && <span data-claude-text-id='say-4-never'>Bob's call read 18:10, so the system has seen it. It goes by that until the clock passes it.</span>}
{step === 5 && trust && <span data-claude-text-id='say-5-trust'>The check asks one thing: is it before 18:10? The clock says 18:05, so Alice is in time.</span>}
{step === 5 && !trust && <span data-claude-text-id='say-5-never'>For the system it's still 18:10, so a hold that has expired stays expired.</span>}
{step === 6 && trust && <span data-claude-text-id='say-6-trust'>A check asks only if the hold has ended. At 18:05 neither has, so one seat is sold twice.</span>}
{step === 6 && !trust && <span data-claude-text-id='say-6-never'>Bob's hold runs to 18:20, so Bob is in time, and the only owner.</span>}
</div>
</div>
</div>;
};
