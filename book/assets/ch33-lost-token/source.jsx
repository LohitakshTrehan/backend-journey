const story = takeover => {
const rows = []; let tokens = 2, held = null;
const put = (time, what, more) => rows.push({ time, what, more, tokens, held, taken: held ? 1 : 0, stuck: tokens === 0 });
put('Start', 'The sale opens', 'two seats, a token for each');
tokens -= 1; held = { who: 'Ada', say: 'Ada, to 10:10' };
put('10:00', 'Ada takes a token, holds 17', 'for ten minutes');
held = { who: 'Ada', say: 'Ada, run out' };
put('10:10', 'Ada\'s hold runs out', 'no sweep has come yet');
tokens -= 1;
if (takeover) held = { who: 'Bob', say: 'Bob, to 10:20' }; else tokens += 1;
put('10:10', 'Bob takes a token, asks for 17', takeover ? 'and it\'s his, for ten minutes' : 'refused, so his token goes back');
if (takeover) put('10:11', 'The sweep finds no ended hold', 'so it gives no token back');
else { held = null; tokens += 1; put('10:11', 'The sweep frees 17', 'and gives Ada\'s token back'); }
return rows; };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const result = r => `${count(r.tokens, 'token', 'tokens')} left + ${count(r.taken, 'seat', 'seats')} taken = ${r.tokens + r.taken}${r.tokens + r.taken < 2 ? ': a token is lost' : ''}`;
export default () => {
const [over, setOver] = useState(true);
const [step, setStep] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const rows = story(over), y0 = 98, rh = 50;
const tile = (x, y, say, kind) => <g><rect x={x} y={y} width='122' height='38' rx='8' fill={kind === 'bad' ? bad : kind === 'held' ? tint : 'none'} fillOpacity={kind === 'bad' ? 0.12 : 1} stroke={kind === 'bad' ? bad : edge} strokeWidth={kind === 'bad' ? 2 : 1.25}/><text x={x + 61} y={y + 24} textAnchor='middle' fontWeight={kind === 'bad' ? 600 : 400} fill={ink}>{say}</text></g>;
const coin = (x, y, on) => <circle cx={x} cy={y} r='9' fill={on ? accent : 'none'} fillOpacity='0.16' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25} strokeDasharray={on ? 'none' : '3 3'}/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = o => { setOver(o); setStep(4); };
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='A takeover that forgets the old token leaves a seat nobody can buy' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A takeover that forgets the old token leaves a seat nobody can buy</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two seats, so two tokens. Tokens left plus seats taken should always make two.</text>
<text data-claude-text-id='h17' x='378' y='86' textAnchor='middle' fontWeight='600' fill={ink}>Seat 17</text><text data-claude-text-id='h18' x='508' y='86' textAnchor='middle' fontWeight='600' fill={ink}>Seat 18</text><text data-claude-text-id='htokens' x='616' y='86' textAnchor='middle' fontWeight='600' fill={ink}>Tokens left</text><text data-claude-text-id='hsum' x='736' y='86' textAnchor='end' fontWeight='600' fill={ink}>+ taken</text>
<g data-claude-anchor='steps'>{rows.map((r, i) => { const y = y0 + i * rh, sum = r.tokens + r.taken; return <g key={i} opacity={step >= i ? 1 : 0.25}><text x='24' y={y + 16} fontWeight='600' fill={ink}>{r.time}</text><text x='76' y={y + 16} fill={ink}>{r.what}</text><text x='76' y={y + 33} fontSize='12' fill={quiet}>{r.more}</text>{tile(317, y, r.held ? r.held.say : 'free', r.held ? 'held' : '')}{tile(447, y, r.stuck ? 'free, no token' : 'free', r.stuck ? 'bad' : '')}{coin(604, y + 19, r.tokens > 0)}{coin(628, y + 19, r.tokens > 1)}<text x='736' y={y + 24} textAnchor='end' fontWeight='600' fill={sum < 2 ? bad : ink}>{`${r.tokens} + ${r.taken} = ${sum}`}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(rows.at(step))}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!over} style={btn(!over)} onClick={() => pick(false)}>Only the sweep ends a hold</button>
<button type='button' aria-pressed={over} style={btn(over)} onClick={() => pick(true)}>A buyer may take it over</button>
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === 4 ? 0.45 : 1 }} disabled={step === 4} onClick={() => setStep(n => Math.min(4, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>A buyer needs a token to reach Postgres, so two tokens let two buyers hold or buy a seat.</span>}
{step === 1 && <span data-claude-text-id='say-1'>Ada's token is out while the seat is hers. One token is left for seat 18.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Ada can't confirm any more. But the seat still says held, and her token is still out.</span>}
{step === 3 && !over && <span data-claude-text-id='say-3s'>A seat whose hold has run out isn't free until the sweep. Bob got in, but the seat he asked for is taken, so his token goes back.</span>}
{step === 3 && over && <span data-claude-text-id='say-3t'>Bob used a token of his own, and Ada's never came back. The takeover should have returned it here.</span>}
{step === 4 && !over && <span data-claude-text-id='say-4s'>Every unpaid hold ends in the sweep, so the sweep can give its token back. The price: seat 17 stood empty for a minute.</span>}
{step === 4 && over && <span data-claude-text-id='say-4t'>The sweep gives a token back for each ended hold it finds. Bob's hold replaced Ada's, so it finds none. Seat 18 is free, but the gate tells every buyer "sold out".</span>}
</div>
</div>
</div>;
};
