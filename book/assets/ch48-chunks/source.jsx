const READ = 3.35e12, OPS = 990e12, WEIGHTS = 8.03e9, WEIGHT_BYTES = 16.06e9, KV = 131072;
const PEOPLE = 64, HISTORY = 2000, LONG = 50000, SENT = 200, END = 1600;
const passMs = (tokens, cached) => 1000 * (cached * KV / READ + Math.max(WEIGHT_BYTES / READ, 2 * WEIGHTS * tokens / OPS));
const run = limit => { const passes = []; let clock = 0, read = 0, wrote = 0; while (clock < END) { const part = clock >= SENT ? Math.min(limit - PEOPLE, LONG - read) : 0, joined = read === LONG; const cached = PEOPLE * (HISTORY - 1 + passes.length) + read + (joined ? wrote - 1 : 0); const ms = passMs(PEOPLE + (joined ? 1 : part), cached); passes.push({ start: clock, ms, end: clock + ms, part }); clock += ms; read += part; if (read === LONG) wrote += 1; } return passes; };
const facts = passes => { const reading = passes.filter(p => p.part > 0), first = reading.at(-1).end; return { reading, first, wait: first - SENT, longest: Math.max(...passes.map(p => p.ms)), usual: reading.map(p => p.ms).sort((a, b) => a - b).at(Math.floor(reading.length / 2)) }; };
const num = n => Math.round(n).toLocaleString('en-US');
export default () => {
const [limit, setLimit] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const passes = run(limit === 0 ? Infinity : limit), f = facts(passes), whole = limit === 0, from = f.reading.at(0).start;
const X = t => 96 + t * 0.4, shown = passes.filter(p => p.end <= END), mid = (X(from) + X(f.first)) / 2;
const ticks = (list, y, h) => list.map(p => `M${X(p.end).toFixed(2)} ${y}v${h}`).join('');
const lane = y => <g><path d={ticks(shown, y, 20)} fill='none' stroke={accent} strokeWidth='1.5'/><path d={`M96 ${y + 22}H736`} stroke='var(--cds-chart-grid)'/></g>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 336' role='img' aria-label='A long prompt read whole freezes everyone; read in parts, it only slows them' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A long prompt read whole freezes everyone; read in parts, it only slows them</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One GPU; time is to scale. A blue mark is one token written. Grey is the long prompt being read, a line for each pass.</text>
<g data-claude-anchor='writers'><text data-claude-text-id='writers' x='24' y='78' fontWeight='600' fill={ink}>Three of 64 people whose answers are being written</text><text data-claude-text-id='writers-have' x='736' y='78' textAnchor='end' fill={quiet}>each with 2,000 tokens so far</text><text data-claude-text-id='p1' x='24' y='128' fontSize='12' fill={quiet}>person 1</text><text data-claude-text-id='p2' x='24' y='156' fontSize='12' fill={quiet}>person 2</text><text data-claude-text-id='p3' x='24' y='184' fontSize='12' fill={quiet}>person 3</text>
{whole && <rect x={X(from)} y='110' width={X(f.first) - X(from)} height='82' fill={bad} fillOpacity='0.08'/>}{lane(114)}{lane(142)}{lane(170)}
{whole ? <text x={mid} y='157' textAnchor='middle' fontWeight='600' fill={bad}>{`nothing for ${(f.longest / 1000).toFixed(1)} s`}</text> : <g><path d={`M${X(from)} 110v-5H${X(f.first)}v5`} fill='none' stroke={quiet} strokeWidth='1.5'/><text x={mid} y='98' textAnchor='middle' fill={ink}>{`slower: a token about every ${num(f.usual)} ms`}</text></g>}</g>
<g data-claude-anchor='long-prompt'><text data-claude-text-id='long' x='24' y='226' fontWeight='600' fill={ink}>One person who sends a prompt of 50,000 tokens</text>
<rect x={X(from)} y='236' width={X(f.first) - X(from)} height='24' fill={tint} stroke={edge} strokeWidth='1.25'/><path d={ticks(f.reading.slice(0, -1), 236, 24)} fill='none' stroke={quiet} strokeWidth='1'/><path d={ticks(shown.filter(p => p.end >= f.first), 238, 20)} fill='none' stroke={accent} strokeWidth='1.5'/><path d={`M96 262H736`} stroke='var(--cds-chart-grid)'/>
<path d={`M${X(SENT)} 232V268`} stroke={ink} strokeWidth='1.5'/><text data-claude-text-id='sent' x={X(SENT)} y='282' textAnchor='middle' fill={ink}>sent at 200 ms</text>
<path d={`M${X(f.first)} 232V268`} stroke={ink} strokeWidth='1.5'/><text data-claude-text-id='first-token' x={X(f.first)} y='282' textAnchor='middle' fill={ink}>first token</text></g>
<g data-claude-anchor='time' fontSize='12'><path d='M96 296H736' stroke={edge} strokeWidth='1.25'/>{[0, 200, 400, 600, 800, 1000, 1200, 1400, 1600].map(t => <g key={t}><path d={`M${X(t)} 292V296`} stroke={edge} strokeWidth='1.25'/>{t % 400 === 0 && <text x={X(t)} y='312' textAnchor={t === 0 ? 'start' : t === END ? 'end' : 'middle'} fill={quiet}>{t === 0 ? '0' : `${num(t)} ms`}</text>}</g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Longest gap: ${num(f.longest)} ms. The long prompt's first token: ${num(f.wait)} ms after it was sent.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={limit === 0} style={btn(limit === 0)} onClick={() => setLimit(0)}>Read it whole</button>
<button type='button' aria-pressed={limit === 4096} style={btn(limit === 4096)} onClick={() => setLimit(4096)}>In parts of 4,096</button>
<button type='button' aria-pressed={limit === 1024} style={btn(limit === 1024)} onClick={() => setLimit(1024)}>In parts of 1,024</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{limit === 0 && <span data-claude-text-id='say-whole'>One pass reads the whole prompt, and all 64 people wait for that pass to end. The one who sent it gets the earliest first token of the three ways.</span>}
{limit !== 0 && <span>{`A pass works on at most ${num(limit)} tokens. The 64 people go first, one token each, and the prompt gets what is left, so reading it takes ${f.reading.length} passes. `}</span>}
{limit === 4096 && <span data-claude-text-id='say-4096'>Nobody freezes, and its first token comes a little later than when it is read whole.</span>}
{limit === 1024 && <span data-claude-text-id='say-1024'>Of the three ways, this one has the smallest gaps, and the latest first token for the long prompt.</span>}
</div>
</div>
</div>;
};
