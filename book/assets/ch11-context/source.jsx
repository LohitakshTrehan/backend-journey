const STEPS = [{ who: 'Ada', say: "Ada's request starts", run: true }, { who: 'Ada', say: 'it waits for Postgres', run: false }, { who: 'Bob', say: "Bob's request starts", run: true }, { who: 'Bob', say: 'it waits for Postgres', run: false }, { who: 'Ada', say: "Ada's goes on: store.get", run: true }];
const globalAt = i => STEPS.slice(0, i + 1).filter((s, k) => s.run && k < 4).at(-1).who;
export default () => {
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const y0 = 96, rh = 44;
const cell = (x, y, text, kind) => <g><rect x={x} y={y} width='144' height='34' rx='8' fill={kind === 'bad' ? bad : kind === 'good' ? accent : 'none'} fillOpacity='0.12' stroke={kind === 'bad' ? bad : kind === 'good' ? accent : edge} strokeWidth={kind === '' ? 1.25 : 2}/><text x={x + 72} y={y + 22} textAnchor='middle' fontWeight={kind === '' ? 400 : 600} fill={ink}>{text}</text></g>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='One thread, two requests: a global variable forgets whose turn it is' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One thread, two requests: a global variable forgets whose turn it is</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. On the right, whose span is current, kept in two ways.</text>
<text data-claude-text-id='h-ada' x='48' y='84' fontWeight='600' fill={ink}>Node's one thread</text><text data-claude-text-id='h-global' x='508' y='84' textAnchor='middle' fontWeight='600' fill={ink}>A global variable</text><text data-claude-text-id='h-context' x='664' y='84' textAnchor='middle' fontWeight='600' fill={ink}>The context</text>
<g data-claude-anchor='steps'>{STEPS.map((s, i) => { const y = y0 + i * rh, x = s.who === 'Ada' ? 48 : 232, last = i === 4; return <g key={i} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 22} fontSize='12' fill={quiet}>{i + 1}</text><rect x={x} y={y} width='172' height='34' rx='8' fill={s.run ? tint : 'none'} stroke={edge} strokeWidth='1.25' strokeDasharray={s.run ? 'none' : '4 4'}/><text x={x + 12} y={y + 22} fontSize='12' fill={s.run ? ink : quiet}>{s.say}</text>{cell(436, y, globalAt(i), last ? 'bad' : '')}{s.run ? cell(592, y, s.who, last ? 'good' : '') : <text x='664' y={y + 22} textAnchor='middle' fontSize='12' fill={quiet}>nobody is running</text>}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 5 && <span data-claude-text-id='is-5'>Ada's store.get goes under Bob's request, or under her own</span>}{step < 5 && <span data-claude-text-id='is-less'>So far, they agree whenever code runs</span>}</div>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} disabled={step === 1} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === 5 ? 0.45 : 1 }} disabled={step === 5} onClick={() => setStep(s => Math.min(5, s + 1))}>Next</button><span>{`Step ${step} of 5`}</span></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>Her request's span becomes the current one.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Her code stops at an await, and the thread is free for someone else.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Bob's span becomes the current one, and the variable forgets Ada's.</span>}
{step === 4 && <span data-claude-text-id='say-4'>Bob's code stops at an await too.</span>}
{step === 5 && <span data-claude-text-id='say-5'>Postgres answered Ada, and her code picks up where it stopped. The variable still says Bob. The context came back with her chain of calls.</span>}
</div>
</div>
</div>;
};
