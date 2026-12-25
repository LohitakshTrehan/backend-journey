const BUDGET = 3000, HOLD = 926, COST = 67;
const start = () => ({ done: 0, held: 0, lost: 0, refused: 0, last: 'start' });
const sum = s => s.done * COST + (s.held + s.lost) * HOLD;
const fits = s => sum(s) + HOLD <= BUDGET;
const ask = s => fits(s) ? { ...s, held: s.held + 1, last: 'ask' } : { ...s, refused: s.refused + 1, last: 'refused' };
const end = s => s.held > 0 ? { ...s, held: s.held - 1, done: s.done + 1, last: 'end' } : s;
const crash = s => s.held > 0 ? { ...s, held: 0, lost: s.lost + s.held, last: 'crash' } : s;
const first = () => ask(ask(ask(ask(end(ask(start()))))));
const num = n => n.toLocaleString('en-US');
export default () => {
const [s, setS] = useState(first);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const K = 0.1813, X = n => 24 + n * K, B = 712 / HOLD, spent = s.done * COST, total = sum(s), ok = fits(s), zero = total === 0 && s.refused === 0;
const run = [...Array.from({ length: s.lost }, () => 'lost'), ...Array.from({ length: s.held }, () => 'held')];
const cell = (x, w, y, h, hot) => <rect x={x} y={y} width={w} height={h} fill={hot ? accent : tint} fillOpacity={hot ? 0.14 : 1} stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 334' role='img' aria-label='A running call holds the most it could cost' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A running call holds the most it could cost</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue is held, grey is spent, in micro-dollars. Every question here is Step 6's.</text>
<g data-claude-anchor='one-call'><text data-claude-text-id='most' x='24' y='84' fontWeight='600' fill={ink}>One question, drawn larger: the most it could cost, 926</text>
{[0, 1, 2].map(i => <g key={i}>{cell(24 + i * 108.5 * B, 108.5 * B, 96, 40, true)}<text x={24 + (i + 0.5) * 108.5 * B} y='113' textAnchor='middle' fontSize='12' fill={ink}>prompt</text><text x={24 + (i + 0.5) * 108.5 * B} y='129' textAnchor='middle' fontSize='12' fill={ink}>{`try ${i + 1}`}</text></g>)}{cell(24 + 325.5 * B, 600 * B, 96, 40, true)}<text data-claude-text-id='longest' x={24 + 625.5 * B} y='121' textAnchor='middle' fontSize='12' fill={ink}>the longest answer allowed, 400 tokens</text>
{cell(24, COST * B, 148, 24, false)}<text data-claude-text-id='real' x={36 + COST * B} y='165' fill={ink}>what it did cost, 67: one try, a prompt of 134 tokens, not the 434 held for, and an answer of 22</text></g>
<g data-claude-anchor='day'><text data-claude-text-id='day' x='24' y='214' fontWeight='600' fill={ink}>One user's day: the budget is 3,000</text>
<rect x='24' y='238' width={X(BUDGET) - 24} height='44' fill='none' stroke={edge} strokeWidth='1.25'/>
{Array.from({ length: s.done }, (_, i) => <g key={i}>{cell(X(i * COST), COST * K, 238, 44, false)}</g>)}
{run.map((r, i) => { const x = X(spent + i * HOLD); return <g key={i}><rect x={x} y='238' width={HOLD * K} height='44' fill={r === 'lost' ? bad : accent} fillOpacity='0.14' stroke={r === 'lost' ? bad : accent} strokeWidth='2'/><text x={x + HOLD * K / 2} y='265' textAnchor='middle' fill={ink}>{r === 'lost' ? '926, never settled' : '926 held'}</text></g>; })}
<rect x={X(total)} y='238' width={HOLD * K} height='44' fill='none' stroke={ok ? quiet : bad} strokeWidth='1.5' strokeDasharray='5 4'/><text x={ok ? X(total + HOLD / 2) : 736} y={ok ? 265 : 304} textAnchor={ok ? 'middle' : 'end'} fill={ink}>{ok ? 'the next fits' : `the next, 926 more, doesn't fit`}</text>
<path d={`M${X(BUDGET)} 228V286`} stroke={ink} strokeWidth='2.5'/><text x={X(BUDGET)} y='222' textAnchor='middle' fontWeight='600' fill={ink}>3,000</text>{spent > 0 && <text x='24' y='304' fill={ink}>{`${num(spent)} spent`}</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${num(spent)} spent${s.lost > 0 ? `, ${num(s.held * HOLD)} held and ${num(s.lost * HOLD)} never settled` : ` and ${num(s.held * HOLD)} held`}: ${num(total)} of 3,000. Refused: ${s.refused}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(false)} onClick={() => setS(ask)}>Ask</button>
<button type='button' disabled={s.held === 0} style={btn(s.held === 0)} onClick={() => setS(end)}>An answer ends</button>
<button type='button' disabled={s.held === 0} style={btn(s.held === 0)} onClick={() => setS(crash)}>The server crashes</button>
<button type='button' disabled={zero} style={btn(zero)} onClick={() => setS(start())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'start' && <span data-claude-text-id='say-start'>Nothing is held or spent yet. Ask a few questions at once.</span>}
{s.last === 'ask' && <span data-claude-text-id='say-ask'>Nobody knows yet how long the answer will be, so the most it could cost is set aside.</span>}
{s.last === 'end' && <span data-claude-text-id='say-end'>The hold of 926 became the real cost, 67. The other 859 are free again.</span>}
{s.last === 'crash' && <span data-claude-text-id='say-crash'>Nobody can say what those calls used. After 15 minutes, the user's next question settles each at all 926, so the space doesn't come back today.</span>}
{s.last === 'refused' && s.held > 0 && <span data-claude-text-id='say-refused'>The route answers 429. What's only held can come back, so there may be room again when an answer ends.</span>}
{s.last === 'refused' && s.held === 0 && <span data-claude-text-id='say-full'>The route answers 429, and nothing is running that could free some room. The budget starts again at midnight UTC.</span>}
</div>
</div>
</div>;
};
