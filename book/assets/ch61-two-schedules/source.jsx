const EVERY = 100, SHORT = 10, UNTIL = 800;
const runs = (first, due) => { const list = []; let end = 0; for (let k = 0; k < 20; k++) { const at = due(k, end), start = Math.max(at, end); if (start >= UNTIL) break; end = start + (k === 0 ? first : SHORT); list.push({ k, due: at, start, end }); } return list; }, runsCopy2_ = (first, due) => { const list = []; let end = 0; for (let k = 0; k < 20; k++) { const at = due(k, end), start = Math.max(at, end); if (start >= UNTIL) break; end = start + (k === 0 ? first : SHORT); list.push({ k, due: at, start, end }); } return list; };
const fixedRate = first => runs(first, k => k * EVERY);
const fixedDelay = first => runsCopy2_(first, (k, end) => k === 0 ? 0 : end + EVERY);
const sayList = xs => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
export default () => {
const [first, setFirst] = useState(350);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const X = t => 28 + t * 0.87, rate = fixedRate(first), delay = fixedDelay(first), late = rate.filter(r => r.start > r.due);
const bar = (r, y, hot) => <rect key={r.k} x={X(r.start) + 0.5} y={y} width={Math.max(6, (r.end - r.start) * 0.87 - 1.5)} height='30' rx='3' fill={hot ? accent : tint} fillOpacity={hot ? 0.3 : 1} stroke={hot ? accent : quiet} strokeWidth={hot ? 1.75 : 1.25}/>;
return <div>
<svg viewBox='0 0 760 324' role='img' aria-label='After a slow run, fixed rate catches up and fixed delay just moves on' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>After a slow run, fixed rate catches up and fixed delay just moves on</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each bar is a run. A line joins each fixed-rate run to the time it was due, and blue runs started late.</text>
<g data-claude-anchor='fixed-rate'><text data-claude-text-id='rate' x='24' y='88' fontWeight='600' fill={ink}>Fixed rate</text><text data-claude-text-id='rate-note' x='96' y='88' fill={ink}>due every 100 ms</text>
{rate.map(r => <g key={r.k}><circle cx={X(r.due)} cy='106' r='3' fill={r.start > r.due ? accent : quiet}/><path d={`M${X(r.due)} 106L${X(r.start) + 1} 140`} stroke={r.start > r.due ? accent : quiet} strokeWidth='1.25'/></g>)}{rate.map(r => bar(r, 140, r.start > r.due))}</g>
<g data-claude-anchor='fixed-delay'><text data-claude-text-id='delay' x='24' y='212' fontWeight='600' fill={ink}>Fixed delay</text><text data-claude-text-id='delay-note' x='104' y='212' fill={ink}>100 ms after the run before it ends</text>
{delay.slice(1).map(r => <g key={r.k}><path d={`M${X(r.start - EVERY) + 2} 241H${X(r.start) - 1}M${X(r.start - EVERY) + 2} 237v8M${X(r.start) - 1} 237v8`} stroke={quiet} strokeWidth='1.25'/><text x={X(r.start - EVERY / 2)} y='233' textAnchor='middle' fontSize='12' fill={quiet}>100 ms</text></g>)}{delay.map(r => bar(r, 226, false))}</g>
<g data-claude-anchor='axis' fontSize='12'><path d={`M${X(0)} 276H${X(800)}`} stroke={edge} strokeWidth='1.25'/><path d={[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => `M${X(k * 100)} 276v5`).join('')} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='t0' x={X(0)} y='298' textAnchor='middle' fill={quiet}>0</text><text data-claude-text-id='t200' x={X(200)} y='298' textAnchor='middle' fill={quiet}>200</text><text data-claude-text-id='t400' x={X(400)} y='298' textAnchor='middle' fill={quiet}>400</text><text data-claude-text-id='t600' x={X(600)} y='298' textAnchor='middle' fill={quiet}>600</text><text data-claude-text-id='t800' x='736' y='298' textAnchor='end' fill={quiet}>800 ms</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Started before 800 ms: ${rate.length} runs at a fixed rate, ${delay.length} with a fixed delay`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`The first run: ${first} ms`}<input type='range' min='10' max='350' step='10' value={first} onChange={e => setFirst(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{late.length > 0 && <span>{late.length === 1 ? `The run due at ${late.at(0).due} ms had to wait, and starts as soon as the first one ends.` : `The runs due at ${sayList(late.map(r => r.due))} ms had to wait. They start back to back, none skipped and none overlapping.`}</span>}{late.length > 0 && <span data-claude-text-id='say-late'> A fixed delay counts from the end of each run, so it has nothing to catch up.</span>}
{late.length === 0 && <span data-claude-text-id='say-on-time'>The first run ends in time for the next, so a fixed rate keeps its beat. A fixed delay adds each run's own length, so its runs slip later and later.</span>}
</div>
</div>
</div>;
};
