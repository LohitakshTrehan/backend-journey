const WAYS = [
{ id: 'naive', button: 'Read, then write', end: '11 likes, not 12: A\'s like is lost', start: { n: 10 }, steps: [{ at: 0, say: 'reads 10', n: 10 }, { at: 1, say: 'reads 10', n: 10 }, { at: 0, say: 'writes 11, commits', n: 11 }, { at: 1, say: 'adds 1 to its old 10: 11', n: 11 }, { at: 1, say: 'writes 11, commits', n: 11, tone: 'bad', lost: true }] },
{ id: 'atomic', button: 'One UPDATE', end: '12 likes: B waited, then added 1 to A\'s 11', start: { n: 10 }, steps: [{ at: 0, say: 'UPDATE: 10 + 1 = 11', n: 10 }, { at: 1, say: 'UPDATE: waits for A', until: 3, n: 10 }, { at: 0, say: 'commits', n: 11 }, { at: 1, say: 'UPDATE: 11 + 1 = 12', n: 11, tone: 'hot' }, { at: 1, say: 'commits', n: 12 }] },
{ id: 'lock', button: 'FOR UPDATE', end: '12 likes: B waited, then read A\'s 11', start: { n: 10 }, steps: [{ at: 0, say: 'locks the row, reads 10', n: 10 }, { at: 1, say: 'asks for the lock: waits', until: 3, n: 10 }, { at: 0, say: 'writes 11, commits', n: 11 }, { at: 1, say: 'gets the lock, reads 11', n: 11, tone: 'hot' }, { at: 1, say: 'writes 12, commits', n: 12 }] },
{ id: 'rr', button: 'Repeatable Read', end: '12 likes: B failed, and ran again', start: { n: 10 }, steps: [{ at: 0, say: 'reads 10', n: 10 }, { at: 1, say: 'reads 10', n: 10 }, { at: 0, say: 'writes 11, commits', n: 11 }, { at: 1, say: 'writes 11: fails, 40001', n: 11, tone: 'bad' }, { at: 1, say: 'again: reads 11, writes 12', n: 12, tone: 'hot' }] },
{ id: 'cas', button: 'Compare-and-set', end: '12 likes: B changed 0 rows, and tried again', start: { n: 10, v: 7 }, steps: [{ at: 0, say: 'reads 10, version 7', n: 10, v: 7 }, { at: 1, say: 'reads 10, version 7', n: 10, v: 7 }, { at: 0, say: 'version is 7: writes 11', n: 11, v: 8 }, { at: 1, say: 'version isn\'t 7: 0 rows', n: 11, v: 8 }, { at: 1, say: 'again: reads 11, writes 12', n: 12, v: 9, tone: 'hot' }] }];
const stateAt = (way, step) => step === 0 ? way.start : way.steps.at(step - 1);
const words = s => s.v ? `${s.n}, version ${s.v}` : `${s.n}`;
export default () => {
const [id, setId] = useState('naive');
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const way = WAYS.find(w => w.id === id), last = way.steps.length, y0 = 96, rh = 44;
const rows = (s, i) => !s.until ? 1 : (step > i ? Math.min(step, s.until) : s.until) - i;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='Two likes at once: one way loses a like, and four ways keep both' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two likes at once: one way loses a like, and four ways keep both</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two transactions each like n1, which starts with 10. Time runs down, and grey means waiting.</text>
<text data-claude-text-id='a' x='48' y='84' fontWeight='600' fill={ink}>A</text><text data-claude-text-id='b' x='284' y='84' fontWeight='600' fill={ink}>B</text><text data-claude-text-id='likes' x='560' y='84' fontWeight='600' fill={ink}>Likes, once committed</text>
<g data-claude-anchor='steps'>{way.steps.map((s, i) => { const y = y0 + i * rh, x = s.at === 1 ? 284 : 48, color = s.tone === 'bad' ? bad : accent, changed = s.n !== stateAt(way, i).n; return <g key={`${id}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 23} fontSize='12' fill={quiet}>{i + 1}</text><rect x={x} y={y} width='222' height={36 + (rows(s, i) - 1) * rh} rx='8' fill={s.tone ? color : s.until ? tint : 'none'} fillOpacity={s.tone ? 0.12 : 1} stroke={s.tone ? color : edge} strokeWidth={s.tone ? 2 : 1.25}/><text x={x + 14} y={y + 23} fontWeight={s.tone ? 600 : 400} fill={ink}>{s.say}</text><rect x='560' y={y} width='176' height='36' rx='8' fill={s.lost ? bad : 'none'} fillOpacity='0.12' stroke={s.lost ? bad : edge} strokeWidth={s.lost ? 2 : 1.25}/><text x='574' y={y + 23} fontWeight={changed || s.lost ? 600 : 400} fill={changed || s.lost ? ink : quiet}>{words(s)}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === last ? way.end : step === 0 ? 'At the start: 10 likes' : `After step ${step}: ${stateAt(way, step).n} likes committed`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={{ ...btn(w.id === id), padding: '6px 10px' }} onClick={() => { setId(w.id); setStep(w.steps.length); }}>{w.button}</button>)}
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === last ? 0.45 : 1 }} disabled={step === last} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'naive' && <span data-claude-text-id='say-naive'>B works out 11 from the 10 it read before A wrote, so its write erases A's, and neither one gets an error.</span>}
{id === 'atomic' && <span data-claude-text-id='say-atomic'>The database reads and writes under the row's lock. B waits until A commits, then adds one to the new value.</span>}
{id === 'lock' && <span data-claude-text-id='say-lock'>A's read takes the row's lock, so B can't read with FOR UPDATE until A commits. By then the value is 11.</span>}
{id === 'rr' && <span data-claude-text-id='say-rr'>B's snapshot still says 10, so Postgres refuses its write rather than erase A's. Your code has to run B again, from the start.</span>}
{id === 'cas' && <span data-claude-text-id='say-cas'>At first, both UPDATEs say WHERE version = 7. A's makes the version 8, so B's finds no row to change. Your code has to notice, read again, and try with version 8.</span>}
</div>
</div>
</div>;
};
