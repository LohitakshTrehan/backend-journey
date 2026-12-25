const READ = 337, WRITE = 8;
const times = (prompt, answer) => ({ read: prompt / READ, writing: answer / WRITE, all: prompt / READ + answer / WRITE });
const grid = (n, x, y, cols) => Array.from({ length: n }, (_, i) => `M${x + (i % cols) * 8} ${y + Math.floor(i / cols) * 8}h0.01`).join('');
const secs = s => `${s.toFixed(1)} s`;
const num = n => n.toLocaleString('en-US');
export default () => {
const [prompt, setPrompt] = useState(2000);
const [answer, setAnswer] = useState(300);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const t = times(prompt, answer), X = s => 24 + s * 7.9, x1 = X(t.read), x2 = X(t.all);
const lab = { display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap' };
return <div>
<svg viewBox='0 0 760 336' role='img' aria-label='One pass reads the prompt; then every token of the answer is a pass' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One pass reads the prompt; then every token of the answer is a pass</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Gemma 4 E2B on this book's 4-core cloud machine, once loaded. Grey is reading, blue is writing.</text>
<g data-claude-anchor='one-second'><text data-claude-text-id='read-1s' x='24' y='84' fontWeight='600' fill={ink}>One second of reading: about 337 tokens</text><path d={grid(READ, 28, 100, 43)} fill='none' stroke={quiet} strokeOpacity='0.6' strokeWidth='6' strokeLinecap='square'/><text data-claude-text-id='write-1s' x='424' y='84' fontWeight='600' fill={ink}>One second of writing: about 8 tokens</text><path d={grid(WRITE, 428, 100, 43)} fill='none' stroke={accent} strokeWidth='6' strokeLinecap='square'/></g>
<g data-claude-anchor='request'><text data-claude-text-id='request' x='24' y='196' fontWeight='600' fill={ink}>One question, in seconds</text>
<rect x={X(0)} y='232' width={x1 - X(0)} height='30' fill={tint} stroke={edge} strokeWidth='1.25'/><rect x={x1} y='232' width={x2 - x1} height='30' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>
{x1 - X(0) > 62 && <text data-claude-text-id='reading' x={(X(0) + x1) / 2} y='252' textAnchor='middle' fill={ink}>reading</text>}{x2 - x1 > 62 && <text data-claude-text-id='writing' x={(x1 + x2) / 2} y='252' textAnchor='middle' fill={ink}>writing</text>}
<path d={`M${x1} 214V262`} stroke={ink} strokeWidth='1.5'/><text x={x1 + 7} y='224' fill={ink}>{`first token, ${secs(t.read)}`}</text>
<text x={Math.min(x2, 736)} y='280' textAnchor={x2 > 150 ? 'end' : 'start'} fill={ink}>{`last token, ${secs(t.all)}`}</text></g>
<g data-claude-anchor='axis'><path d={`M${X(0)} 296H${X(90)}`} stroke={edge} strokeWidth='1.25'/>{[0, 15, 30, 45, 60, 75, 90].map(s => <g key={s}><path d={`M${X(s)} 292V296`} stroke={edge} strokeWidth='1.25'/><text x={X(s)} y='312' textAnchor={s === 0 ? 'start' : s === 90 ? 'end' : 'middle'} fontSize='12' fill={quiet}>{s === 0 ? '0' : `${s} s`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`First token after about ${secs(t.read)}, the last after about ${secs(t.all)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px', fontSize: 13 }}>
<label style={lab}>{`Prompt: ${num(prompt)} tokens`}<input type='range' min='100' max='9000' step='100' value={prompt} onChange={e => setPrompt(Number(e.target.value))} style={{ width: 160 }}/></label>
<label style={lab}>{`Answer: ${num(answer)} tokens`}<input type='range' min='10' max='500' step='10' value={answer} onChange={e => setAnswer(Number(e.target.value))} style={{ width: 160 }}/></label>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{t.writing > t.read ? <span data-claude-text-id='say-write'>Most of the wait is writing. Here, one written token takes as long as reading about 40.</span> : <span data-claude-text-id='say-read'>Most of the wait is reading, because the prompt is more than 40 times as long as the answer.</span>}</div>
</div>
</div>;
};
