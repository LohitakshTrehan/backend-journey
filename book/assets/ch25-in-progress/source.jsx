const EVERY = 0.5, LINE = 60, END = 70;
const bars = takes => Array.from({ length: END / EVERY }, (_, i) => ({ i, from: i * EVERY, to: i * EVERY + takes }));
const crossed = list => list.filter(b => b.from <= LINE && b.to > LINE);
export default () => {
const [takes, setTakes] = useState(25);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const all = bars(takes), hit = crossed(all), X = t => 24 + t * 8.2, Y = i => 90 + i * 2;
const draw = list => list.map(b => `M${X(b.from).toFixed(1)} ${Y(b.i)}H${X(Math.min(b.to, END)).toFixed(1)}`).join('');
const y1 = Y(hit.at(0).i) - 1, y2 = Y(hit.at(-1).i) + 1, mid = (y1 + y2) / 2;
return <div>
<svg viewBox='0 0 760 416' role='img' aria-label='Slower answers mean more requests in progress, at the same traffic' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Slower answers mean more requests in progress, at the same traffic</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One bar per request, 2,000 starting every second. The line is one moment, and blue bars cross it.</text>
<g data-claude-anchor='requests'><path d={draw(all.filter(b => !hit.includes(b)))} fill='none' stroke={edge} strokeWidth='1.4'/><path d={draw(hit)} fill='none' stroke={accent} strokeWidth='1.4'/></g>
<g data-claude-anchor='moment'><path d={`M${X(LINE)} 82V376`} stroke={ink} strokeWidth='1.5'/><text data-claude-text-id='moment' x={X(LINE)} y='76' textAnchor='middle' fill={ink}>one moment</text></g>
<g data-claude-anchor='count'><path d={`M604 ${y1}h8V${y2}h-8`} fill='none' stroke={accent} strokeWidth='2'/><text x='622' y={mid + 4} fontWeight='600' fill={ink}>{`${hit.length} in progress`}</text></g>
<g data-claude-anchor='pool'><path d='M32 309h-8V329h8' fill='none' stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='pool' x='42' y='323' fill={ink}>10 bars: all that a pool of 10 can hold</text></g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t0' x='24' y='392' fill={quiet}>0 ms</text><text data-claude-text-id='t60' x={X(LINE)} y='392' textAnchor='middle' fill={quiet}>60 ms</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`2,000 a second × ${takes} ms = ${2000 * takes / 1000} in progress`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Each takes: ${takes} ms`}<input type='range' min='5' max='50' step='5' value={takes} onChange={e => setTakes(Number(e.target.value))} style={{ width: 220 }}/></label>
<div style={{ minHeight: 42, marginTop: 12 }}>
{takes > 5 && <span data-claude-text-id='say-many'>If each request holds a database connection all that time, a pool of 10 can't keep up. The traffic is the same at every setting.</span>}
{takes === 5 && <span data-claude-text-id='say-ten'>If each request holds a database connection all that time, a pool of 10 has just enough, and only because these come evenly spaced. At random times, a queue would grow.</span>}
</div>
</div>
</div>;
};
