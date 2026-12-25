const WAYS = [
{ id: 'two', button: 'SELECT, then INSERT', steps: [{ at: 0, say: 'SELECT: no such key', table: 'empty' }, { at: 1, say: 'SELECT: no such key', table: 'empty' }, { at: 0, say: 'I am the first', table: 'empty' }, { at: 1, say: 'I am the first', table: 'empty' }] },
{ id: 'one', button: 'One INSERT', steps: [{ at: 0, say: 'INSERT: the row goes in', table: 'the key, not committed' }, { at: 1, say: 'INSERT, same key: waits', table: 'the key, not committed' }, { at: 0, say: 'commits: 1 row, it runs', table: 'the key, held by 1' }, { at: 1, say: '0 rows: reads the saved row', table: 'the key, held by 1' }] }];
export default () => {
const [id, setId] = useState('two');
const [step, setStep] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const way = WAYS.find(w => w.id === id), y0 = 96, rh = 46;
const won = i => id === 'one' && i === 2, both = i => id === 'two' && i >= 2;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 290' role='img' aria-label='Looking and then inserting lets two requests both come first' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Looking and then inserting lets two requests both come first</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A double-click sends the same key twice. Time runs down, and the numbers give the order.</text>
<text data-claude-text-id='r1' x='48' y='84' fontWeight='600' fill={ink}>Request 1</text><text data-claude-text-id='r2' x='284' y='84' fontWeight='600' fill={ink}>Request 2</text><text data-claude-text-id='keys' x='536' y='84' fontWeight='600' fill={ink}>The table of keys</text>
<g data-claude-anchor='steps'>{way.steps.map((s, i) => { const y = y0 + i * rh, x = s.at === 1 ? 284 : 48; return <g key={`${id}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 23} fontSize='12' fill={quiet}>{i + 1}</text><rect x={x} y={y} width='222' height='36' rx='8' fill={both(i) ? bad : won(i) ? accent : tint} fillOpacity={both(i) || won(i) ? 0.12 : 1} stroke={both(i) ? bad : won(i) ? accent : edge} strokeWidth={both(i) || won(i) ? 2 : 1.25}/><text x={x + 14} y={y + 23} fontWeight={both(i) || won(i) ? 600 : 400} fill={ink}>{s.say}</text><rect x='536' y={y} width='200' height='36' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x='550' y={y + 23} fill={s.table === 'empty' ? quiet : ink}>{s.table}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={btn(w.id === id)} onClick={() => { setId(w.id); setStep(4); }}>{w.button}</button>)}
<button type='button' style={{ ...btn(false), marginLeft: 12, opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === 4 ? 0.45 : 1 }} disabled={step === 4} onClick={() => setStep(n => Math.min(4, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{id === 'two' && <span data-claude-text-id='say-two'>Both look before either has inserted: your server runs one line at a time, but it can switch requests at any await. Then both insert. In the lab, the primary key refuses the second INSERT, and that request gets a 500. Without that key, both would run.</span>}
{id === 'one' && <span data-claude-text-id='say-one'>Looking and inserting are one step, inside Postgres. The second request learns that the key is taken as it tries to take it.</span>}
</div>
</div>
</div>;
};
