const run = queued => {
const rows = [], bars = [], waits = [], line = [];
let busy = false;
const deliver = (e, depth) => { const bar = { e, depth, from: rows.length, to: 0 }; bars.push(bar); [1, 2].forEach(who => { const says = who === 1 && e === 'a'; rows.push({ who, e, says }); if (says) publish('b', depth + 1); }); bar.to = rows.length; };
const publish = (e, depth) => {
if (!queued) { deliver(e, depth); return; }
line.push({ e, from: rows.length });
if (busy) return;
busy = true;
while (line.length > 0) { const w = line.shift(); if (rows.length > w.from) waits.push({ ...w, to: rows.length }); deliver(w.e, 0); }
busy = false;
};
publish('a', 0);
return { rows, bars, waits };
};
const heard = (rows, step, who) => rows.slice(0, step).filter(r => r.who === who).map(r => r.e);
export default () => {
const [queued, setQueued] = useState(false);
const [step, setStep] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const { rows, bars, waits } = run(queued), last = rows.length, one = heard(rows, step, 1), two = heard(rows, step, 2), wrong = two.at(0) === 'b';
const inside = i => !queued && i === 1 ? 12 : 0; // delivered at once, listener one hears b inside its own call for a
const Y = r => 106 + r * 46, tall = (from, to) => (to - from) * 46 - 8, on = done => done ? 1 : 0.25;
const list = got => got.length === 0 ? 'nothing yet' : got.join(', then ');
const btn = (o, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const now = step === 0 ? null : rows.at(step - 1);
return <div>
<svg viewBox='0 0 760 362' role='img' aria-label='Delivered at once, b reaches the second listener before a does' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Delivered at once, b reaches the second listener before a does</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The app publishes a. Listener one publishes b while it's being told about a. Time runs down.</text>
<text data-claude-text-id='bus' x='48' y='90' fontWeight='600' fill={ink}>The bus</text><text data-claude-text-id='one' x='264' y='90' fontWeight='600' fill={ink}>Listener one</text><text data-claude-text-id='two' x='508' y='90' fontWeight='600' fill={ink}>Listener two</text>
<g data-claude-anchor='bus-bars'>{bars.map(b => <g key={b.e} opacity={on(step > b.from)}><rect x={48 + b.depth * 98} y={Y(b.from)} width='90' height={tall(b.from, b.to)} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x={93 + b.depth * 98} y={Y(b.from) + 23} textAnchor='middle' fontSize='12' fill={ink}>{`delivers ${b.e}`}</text></g>)}{waits.map(w => <g key={w.e} opacity={on(step > w.from - 1)}><rect x='146' y={Y(w.from)} width='90' height={tall(w.from, w.to)} rx='8' fill={tint}/><text x='191' y={Y(w.from) + 23} textAnchor='middle' fontSize='12' fill={ink}>{`${w.e} waits`}</text></g>)}</g>
<g data-claude-anchor='listeners'>{rows.map((r, i) => <g key={i} opacity={on(step > i)}><text x='24' y={Y(i) + 23} fontSize='12' fill={quiet}>{i + 1}</text><rect x={r.who === 1 ? 264 + inside(i) : 508} y={Y(i)} width={r.who === 1 ? 220 - 2 * inside(i) : 228} height={!queued && i === 0 ? tall(0, 3) : 38} rx='8' fill={r.who === 2 ? accent : 'none'} fillOpacity='0.12' stroke={r.who === 2 ? accent : edge} strokeWidth={r.who === 2 ? 2 : 1.25}/><text x={r.who === 1 ? 280 + inside(i) : 524} y={Y(i) + 23} fill={ink}>{r.says ? 'hears a, and publishes b' : `hears ${r.e}`}</text></g>)}</g>
<g data-claude-anchor='heard'><text data-claude-text-id='heard' x='48' y='323' fill={ink}>Heard, in this order</text><rect x='264' y='300' width='220' height='38' rx='8' fill={tint}/><text x='280' y='323' fontWeight='600' fill={ink}>{list(one)}</text><rect x='508' y='300' width='228' height='38' rx='8' fill={wrong ? bad : tint} fillOpacity={wrong ? 0.12 : 1} stroke={wrong ? bad : 'none'} strokeWidth='2'/><text x='524' y='323' fontWeight='600' fill={ink}>{`${list(two)}${wrong ? two.length > 1 ? ': wrong order' : ', and not a yet' : ''}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{now === null ? 'The app publishes a, and nobody has heard it yet' : step === last ? `Listener one heard ${list(one)}. Listener two heard ${list(two)}.` : `${step}. Listener ${now.who === 1 ? 'one' : 'two'} hears ${now.e}${now.says ? ', and publishes b' : ''}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!queued} style={btn(!queued, false)} onClick={() => { setQueued(false); setStep(4); }}>Deliver at once</button>
<button type='button' aria-pressed={queued} style={btn(queued, false)} onClick={() => { setQueued(true); setStep(4); }}>Queue it</button>
<button type='button' disabled={step === 0} style={{ ...btn(false, step === 0), marginLeft: 16 }} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === last} style={btn(false, step === last)} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>The bus tells the listeners in the order they subscribed, so listener one is next.</span>}
{!queued && step === 1 && <span data-claude-text-id='say-once-1'>Listener one hasn't returned: it's still inside its own call to publish.</span>}
{!queued && step === 2 && <span data-claude-text-id='say-once-2'>b goes to every listener in turn, and listener one is first again.</span>}
{!queued && step === 3 && <span data-claude-text-id='say-once-3'>Now b is delivered, publish returns, and the bus can go back to a.</span>}
{!queued && step === 4 && <span data-claude-text-id='say-once-4'>Publishing b is an ordinary function call, so all of b's delivery runs before a's can go on to listener two.</span>}
{queued && step === 1 && <span data-claude-text-id='say-queue-1'>The bus is busy with a, so publish puts b in a queue and returns.</span>}
{queued && step === 2 && <span data-claude-text-id='say-queue-2'>Every listener has heard a, so the bus takes b from the queue.</span>}
{queued && step === 3 && <span data-claude-text-id='say-queue-3'>b goes round in the same order as a did.</span>}
{queued && step === 4 && <span data-claude-text-id='say-queue-4'>The bus finished a for everyone before it started b, so both listeners heard the same order.</span>}
</div>
</div>
</div>;
};
