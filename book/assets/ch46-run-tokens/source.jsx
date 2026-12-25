const FIRST = 800, STEP = 300;
const reads = n => FIRST + STEP * (n - 1);
const total = n => Array.from({ length: n }, (_, i) => reads(i + 1)).reduce((a, b) => a + b, 0);
const num = n => n.toLocaleString('en-US');
const ratio = (a, b) => `${Number((a / b).toFixed(1))}`;
export default () => {
const [n, setN] = useState(7);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const X = t => 60 + t * 0.2, Y = i => 98 + i * 28, calls = Array.from({ length: n }, (_, i) => i + 1);
return <div>
<svg viewBox='0 0 760 346' role='img' aria-label='The model remembers nothing between calls, so each one sends it all again' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The model remembers nothing between calls, so each one sends it all again</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One bar for each model call in a run, as long as the tokens it reads. Grey was read before. Blue is new.</text>
<text data-claude-text-id='h-call' x='24' y='84' fontSize='12' fill={quiet}>Call</text><text data-claude-text-id='h-tokens' x='60' y='84' fontSize='12' fill={quiet}>Tokens read (example numbers)</text>
<g data-claude-anchor='bars'>{calls.map((c, i) => <g key={c}><text x='30' y={Y(i) + 15} fill={ink}>{c}</text>{i > 0 && <rect x={X(0)} y={Y(i)} width={reads(i) * 0.2} height='20' fill={tint} stroke={edge} strokeWidth='1.25'/>}{i > 1 && <path d={Array.from({ length: i - 1 }, (_, k) => `M${X(FIRST + k * STEP)} ${Y(i)}v20`).join('')} stroke={edge} strokeWidth='1.25'/>}<rect x={i > 0 ? X(reads(i)) : X(0)} y={Y(i)} width={(i > 0 ? STEP : FIRST) * 0.2} height='20' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/><text x={X(reads(c)) + 10} y={Y(i) + 15} fontWeight='600' fill={ink}>{num(reads(c))}</text></g>)}</g>
<text data-claude-text-id='note-1' x='278' y='113' fontSize='12' fill={quiet}>the rules, the tools and the task</text>
{n > 1 && <text data-claude-text-id='note-2' x='338' y='141' fontSize='12' fill={quiet}>the same again, and 300 new: a tool call and its result</text>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{n > 1 ? `${n} calls: ${num(total(n))} tokens read, and ${num(total(n) - reads(n))} of them had been read before` : `1 call: ${num(total(1))} tokens read, all of them new`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Model calls: ${n}`}<input type='range' min='1' max='8' step='1' value={n} onChange={e => setN(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{n === 1 && <span data-claude-text-id='say-1'>With one call there's nothing to repeat yet.</span>}
{n === 2 && <span data-claude-text-id='say-2'>The second call reads the first 800 tokens again before it gets to the 300 new ones.</span>}
{n > 2 && <span>{`That's ${ratio(n, 2)} times the calls of a two-call run, and ${ratio(total(n), total(2))} times its tokens.${n === 8 ? ' Eight is the lab\'s limit.' : ''}`}</span>}
</div>
</div>
</div>;
};
