const WAYS = [
{ id: 'naive', button: 'Read, then write', steps: [{ at: 2, say: 'Both read 99 sold, and pick seat 100', n: 99, own: [] }, { at: 0, say: 'writes sold = 100', n: 99, own: [] }, { at: 1, say: 'writes sold = 100: waits', until: 4, n: 99, own: [] }, { at: 0, say: 'adds a ticket, commits', n: 100, own: ['Ada'] }, { at: 1, say: 'writes 100, and adds a ticket', n: 100, own: ['Ada', 'Bob'], tone: 'bad' }] },
{ id: 'lock', button: 'FOR UPDATE', steps: [{ at: 0, say: 'locks the row, reads 99', n: 99, own: [] }, { at: 1, say: 'asks for the lock: waits', until: 3, n: 99, own: [] }, { at: 0, say: 'sells seat 100, commits', n: 100, own: ['Ada'] }, { at: 1, say: 'gets the lock, reads 100', n: 100, own: ['Ada'], tone: 'hot' }, { at: 1, say: 'sold out, so writes nothing', n: 100, own: ['Ada'] }] },
{ id: 'atomic', button: 'One UPDATE', steps: [{ at: 0, say: 'UPDATE: 99 < 100? yes', n: 99, own: [] }, { at: 1, say: 'UPDATE: waits for the row', until: 3, n: 99, own: [] }, { at: 0, say: 'commits: 100 sold', n: 100, own: ['Ada'] }, { at: 1, say: 'checks again: 100 < 100? no', n: 100, own: ['Ada'], tone: 'hot' }, { at: 1, say: 'gets no row back: sold out', n: 100, own: ['Ada'] }] },
{ id: 'unique', button: 'Unique seat', steps: [{ at: 2, say: 'Both see no ticket for seat 100, and pick it', own: [] }, { at: 0, say: 'inserts a ticket for 100', own: [] }, { at: 1, say: 'inserts one too: waits', until: 4, own: [] }, { at: 0, say: 'commits', own: ['Ada'] }, { at: 1, say: 'refused, then sees none left', own: ['Ada'], tone: 'hot' }] }];
const START = { n: 99, own: [] };
const stateAt = (way, step) => step === 0 ? START : way.steps.at(step - 1);
const seat = own => own.length > 0 ? own.join(', ') : 'free';
const result = (way, step) => { const own = stateAt(way, step).own; return step === way.steps.length ? (own.length > 1 ? 'Seat 100 was sold twice: to Ada, and to Bob' : 'Seat 100 was sold once, to Ada. Bob hears "sold out"') : `${step === 0 ? 'At the start' : `After step ${step}`}: seat 100 is ${own.length > 0 ? 'Ada\'s' : 'still free'}`; };
export default () => {
const [id, setId] = useState('atomic');
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const way = WAYS.find(w => w.id === id), last = way.steps.length, y0 = 96, rh = 44;
const rows = (s, i) => !s.until ? 1 : (step > i ? Math.min(step, s.until) : s.until) - i;
const left = s => s.at === 1 ? 254 : 48, wide = s => s.at === 2 ? 442 : s.at === 1 ? 236 : 196;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 334' role='img' aria-label='Every way makes the second buyer wait. The safe ones check once the wait is over' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Every way makes the second buyer wait. The safe ones check once the wait is over</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>99 of 100 seats are sold, and two buyers want the last one. Time runs down, and grey means waiting.</text>
<text data-claude-text-id='ada' x='48' y='84' fontWeight='600' fill={ink}>Ada</text><text data-claude-text-id='bob' x='254' y='84' fontWeight='600' fill={ink}>Bob</text><text data-claude-text-id='committed' x='500' y='84' fontWeight='600' fill={ink}>Committed in Postgres</text>
<g data-claude-anchor='steps'>{way.steps.map((s, i) => { const y = y0 + i * rh, color = s.tone === 'bad' ? bad : accent, before = stateAt(way, i), changed = s.own.length !== before.own.length, lost = s.own.length > 1; return <g key={`${id}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 23} fontSize='12' fill={quiet}>{i + 1}</text><rect x={left(s)} y={y} width={wide(s)} height={36 + (rows(s, i) - 1) * rh} rx='8' fill={s.tone ? color : s.until ? tint : 'none'} fillOpacity={s.tone ? 0.12 : 1} stroke={s.tone ? color : edge} strokeWidth={s.tone ? 2 : 1.25}/><text x={left(s) + 12} y={y + 23} fontWeight={s.tone ? 600 : 400} fill={ink}>{s.say}</text><rect x='500' y={y} width='236' height='36' rx='8' fill={lost ? bad : 'none'} fillOpacity='0.12' stroke={lost ? bad : edge} strokeWidth={lost ? 2 : 1.25}/>{s.n && <text x='512' y={y + 23} fontWeight={changed && s.n !== before.n ? 600 : 400} fill={changed ? ink : quiet}>{`sold ${s.n}`}</text>}<text x={s.n ? 586 : 512} y={y + 23} fontWeight={changed ? 600 : 400} fill={changed ? ink : quiet}>{`seat 100: ${seat(s.own)}`}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(way, step)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={btn(w.id === id)} onClick={() => { setId(w.id); setStep(w.steps.length); }}>{w.button}</button>)}
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === last ? 0.45 : 1 }} disabled={step === last} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'naive' && <span data-claude-text-id='say-naive'>Bob's UPDATE waits for the row too, but the wait doesn't help. It was told to write 100, so it writes 100, and nothing looks at the counter again.</span>}
{id === 'lock' && <span data-claude-text-id='say-lock'>Ada's read locks the show's row, so Bob's read has to wait. When it runs, it sees what Ada committed.</span>}
{id === 'atomic' && <span data-claude-text-id='say-atomic'>Once Ada commits, Postgres checks Bob's WHERE clause again, on the row as she left it. The condition is then false, so his UPDATE changes nothing.</span>}
{id === 'unique' && <span data-claude-text-id='say-unique'>The index has room for one ticket per seat, so Bob's INSERT waits to see if Ada's commits. Once it does, his adds nothing, and he looks for another seat.</span>}
</div>
</div>
</div>;
};
