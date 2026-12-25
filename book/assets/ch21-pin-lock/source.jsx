const PLANS = { free: { limit: 1, have: 0 }, paid: { limit: 3, have: 2 } };
const rowsLocked = (what, plan) => what === 'user' ? { user: true, pins: 0 } : { user: false, pins: plan.have };
const story = (what, plan) => { const l = rowsLocked(what, plan), held = l.user || l.pins > 0, take = what === 'user' ? 'locks the user\'s row' : `locks the pins: ${l.pins} rows`, room = `counts ${plan.have}: room for one more`, has = n => ({ pins: n, locked: l }); return held ? [{ a: take, ...has(plan.have) }, { b: 'asks for the same lock: waits', until: 4, ...has(plan.have) }, { a: room, ...has(plan.have) }, { a: 'inserts a pin, commits', ...has(plan.have + 1) }, { b: `goes on, counts ${plan.have + 1}: refused`, tone: 'hot', ...has(plan.have + 1) }] : [{ a: take, ...has(plan.have) }, { b: take, ...has(plan.have) }, { a: room, ...has(plan.have) }, { b: room, ...has(plan.have) }, { a: 'inserts a pin, commits', b: 'inserts a pin, commits', tone: 'bad', ...has(plan.have + 2) }]; };
export default () => {
const [what, setWhat] = useState('pins');
const [who, setWho] = useState('free');
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const plan = Object.entries(PLANS).find(([k]) => k === who).at(1), steps = story(what, plan), now = step === 0 ? plan.have : steps.at(step - 1).pins, y0 = 96, rh = 44;
const rows = (s, i) => !s.until ? 1 : (step > i ? Math.min(step, s.until) : s.until) - i;
const box = (x, y, say, s, i) => { const color = s.tone === 'bad' ? bad : accent; return <g><rect x={x} y={y} width='222' height={36 + (rows(s, i) - 1) * rh} rx='8' fill={s.tone ? color : s.until ? tint : 'none'} fillOpacity={s.tone ? 0.12 : 1} stroke={s.tone ? color : edge} strokeWidth={s.tone ? 2 : 1.25}/><text x={x + 14} y={y + 23} fontWeight={s.tone ? 600 : 400} fill={ink}>{say}</text></g>; };
const padlock = (x, y) => <g><rect x={x - 6} y={y - 1} width='12' height='9' rx='2' fill={ink}/><path d={`M${x - 4} ${y - 1}v-3a4 4 0 0 1 8 0v3`} fill='none' stroke={ink} strokeWidth='1.75'/></g>;
const row = (x, y, w, locked, over) => <rect x={x} y={y} width={w} height='36' rx='8' fill={over ? bad : locked ? accent : 'none'} fillOpacity='0.14' stroke={over ? bad : locked ? accent : edge} strokeWidth={over || locked ? 2 : 1.25}/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='With no pins yet, locking the pins stops nobody' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>With no pins yet, locking the pins stops nobody</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One user pins two notes at once. Time runs down, grey means waiting, and a padlock marks a locked row.</text>
<text data-claude-text-id='r1' x='48' y='84' fontWeight='600' fill={ink}>Request 1</text><text data-claude-text-id='r2' x='284' y='84' fontWeight='600' fill={ink}>Request 2</text><text data-claude-text-id='user' x='536' y='84' fontWeight='600' fill={ink}>User</text><text data-claude-text-id='pins' x='634' y='84' fontWeight='600' fill={ink}>Pins</text>
<g data-claude-anchor='steps'>{steps.map((s, i) => { const y = y0 + i * rh; return <g key={`${what}${who}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 23} fontSize='12' fill={quiet}>{i + 1}</text>{s.a && box(48, y, s.a, s, i)}{s.b && box(284, y, s.b, s, i)}{row(536, y, 86, s.locked.user, false)}<text x={s.locked.user ? 566 : 579} y={y + 23} textAnchor={s.locked.user ? 'start' : 'middle'} fill={ink}>{`limit ${plan.limit}`}</text>{s.locked.user && padlock(552, y + 17)}{s.pins === 0 && <text x='634' y={y + 23} fill={quiet}>{'no rows'}</text>}{Array.from({ length: s.pins }, (_, k) => <g key={k}>{row(634 + k * 36, y, 30, k < s.locked.pins, k >= plan.limit)}{k < s.locked.pins ? padlock(649 + k * 36, y + 17) : <text x={649 + k * 36} y={y + 22} textAnchor='middle' fontSize='12' fill={ink}>{'pin'}</text>}</g>)}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step === 5 ? '' : step === 0 ? 'At the start: ' : `After step ${step}: `}${now} pinned; the limit is ${plan.limit}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={what === 'pins'} style={btn(what === 'pins')} onClick={() => { setWhat('pins'); setStep(5); }}>Lock the pins</button>
<button type='button' aria-pressed={what === 'user'} style={btn(what === 'user')} onClick={() => { setWhat('user'); setStep(5); }}>Lock the user's row</button>
<button type='button' aria-pressed={who === 'free'} style={{ ...btn(who === 'free'), marginLeft: 12 }} onClick={() => { setWho('free'); setStep(5); }}>Free: none pinned</button>
<button type='button' aria-pressed={who === 'paid'} style={btn(who === 'paid')} onClick={() => { setWho('paid'); setStep(5); }}>Paid: two pinned</button>
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === 5 ? 0.45 : 1 }} disabled={step === 5} onClick={() => setStep(n => Math.min(5, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{what === 'pins' && who === 'free' && <span data-claude-text-id='say-none'>FOR UPDATE finds no pins, so it locks 0 rows, with no error. Nobody waits, and neither request sees the pin the other is about to insert.</span>}
{what === 'pins' && who === 'paid' && <span data-claude-text-id='say-some'>The same lock works here, but only because there are pins to lock. Request 2 waits for them, then counts with a new query, which sees the new pin too.</span>}
{what === 'user' && <span data-claude-text-id='say-user'>Every user has a row, with or without pins, so there is always something to lock. Two requests for one user take turns.</span>}
</div>
</div>
</div>;
};
