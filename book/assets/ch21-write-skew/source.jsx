const WAYS = [
{ id: 'rr', button: 'Repeatable Read', end: '0 on call: both COMMITs succeed, and nobody is left', steps: [{ at: 0, say: 'counts 2 on call', n: 2 }, { at: 1, say: 'counts 2 on call', n: 2 }, { at: 0, say: 'goes off call', n: 2 }, { at: 1, say: 'goes off call', n: 2 }, { at: 0, say: 'COMMIT', n: 1 }, { at: 1, say: 'COMMIT', n: 0, tone: 'bad', lost: true }] },
{ id: 'ser', button: 'Serializable', end: '1 on call: Bob is refused at COMMIT, and stays', steps: [{ at: 0, say: 'counts 2 on call', n: 2 }, { at: 1, say: 'counts 2 on call', n: 2 }, { at: 0, say: 'goes off call', n: 2 }, { at: 1, say: 'goes off call', n: 2 }, { at: 0, say: 'COMMIT', n: 1 }, { at: 1, say: 'COMMIT fails: 40001', n: 1, tone: 'bad' }, { at: 1, say: 'again: counts 1, so stays', n: 1, tone: 'hot' }] },
{ id: 'lock', button: 'Lock the rows first', end: '1 on call: Bob waits, counts 1, and stays', steps: [{ at: 0, say: 'locks both rows, counts 2', n: 2 }, { at: 1, say: 'asks for the locks: waits', until: 4, n: 2 }, { at: 0, say: 'goes off call', n: 2 }, { at: 0, say: 'COMMIT', n: 1 }, { at: 1, say: 'goes on: counts 1, so stays', n: 1, tone: 'hot' }] }];
const onCall = (way, step) => step === 0 ? 2 : way.steps.at(step - 1).n;
export default () => {
const [id, setId] = useState('rr');
const [step, setStep] = useState(6);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const way = WAYS.find(w => w.id === id), last = way.steps.length, y0 = 96, rh = 42;
const rows = (s, i) => !s.until ? 1 : (step > i ? Math.min(step, s.until) : s.until) - i;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 404' role='img' aria-label='Both check, then both write: a snapshot alone lets both through' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Both check, then both write: a snapshot alone lets both through</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Alice and Bob each ask to go off call, and one must stay. Time runs down, and grey means waiting.</text>
<text data-claude-text-id='alice' x='48' y='84' fontWeight='600' fill={ink}>Alice's transaction</text><text data-claude-text-id='bob' x='284' y='84' fontWeight='600' fill={ink}>Bob's transaction</text><text data-claude-text-id='on-call' x='560' y='84' fontWeight='600' fill={ink}>On call, once committed</text>
<g data-claude-anchor='steps'>{way.steps.map((s, i) => { const y = y0 + i * rh, x = s.at === 1 ? 284 : 48, color = s.tone === 'bad' ? bad : accent, changed = s.n !== onCall(way, i); return <g key={`${id}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 22} fontSize='12' fill={quiet}>{i + 1}</text><rect x={x} y={y} width='222' height={34 + (rows(s, i) - 1) * rh} rx='8' fill={s.tone ? color : s.until ? tint : 'none'} fillOpacity={s.tone ? 0.12 : 1} stroke={s.tone ? color : edge} strokeWidth={s.tone ? 2 : 1.25}/><text x={x + 14} y={y + 22} fontWeight={s.tone ? 600 : 400} fill={ink}>{s.say}</text><rect x='560' y={y} width='176' height='34' rx='8' fill={s.lost ? bad : 'none'} fillOpacity='0.12' stroke={s.lost ? bad : edge} strokeWidth={s.lost ? 2 : 1.25}/><text x='574' y={y + 22} fontWeight={changed ? 600 : 400} fill={changed ? ink : quiet}>{s.n === 0 ? '0: nobody left' : s.n}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === last ? way.end : `${step === 0 ? 'At the start' : `After step ${step}`}: ${onCall(way, step)} on call`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={btn(w.id === id)} onClick={() => { setId(w.id); setStep(w.steps.length); }}>{w.button}</button>)}
<button type='button' style={{ ...btn(false), marginLeft: 12, opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === last ? 0.45 : 1 }} disabled={step === last} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'rr' && <span data-claude-text-id='say-rr'>Each changes only their own row, so no lock makes anyone wait, and each snapshot really does show 2.</span>}
{id === 'ser' && <span data-claude-text-id='say-ser'>Nobody waits. Postgres notices that each read what the other then changed, and refuses the second COMMIT. Your code runs Bob's transaction again.</span>}
{id === 'lock' && <span data-claude-text-id='say-lock'>Both rows are locked before anyone counts, so Bob waits. By the time he counts, Alice is off call. This works at Read Committed.</span>}
</div>
</div>
</div>;
};
