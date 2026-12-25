const TOTAL = 1000, FAST = 50, SLOW = 2000;
const timeOf = (rank, slow) => rank > TOTAL - slow ? SLOW : FAST;
const average = slow => ((TOTAL - slow) * FAST + slow * SLOW) / TOTAL;
const percentile = (p, slow) => timeOf(Math.ceil(p * TOTAL / 100), slow);
export default () => {
const [slow, setSlow] = useState(20);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', muted = 'var(--cds-chart-muted)';
const p50 = percentile(50, slow), p99 = percentile(99, slow), avg = average(slow);
const X = n => 24 + ((n - 1) % 50) * 12, Y = n => 76 + Math.floor((n - 1) / 50) * 11;
const ms = v => `${v.toLocaleString('en-US', { maximumFractionDigits: 0 })} ms`;
const ring = n => <rect x={X(n) - 3} y={Y(n) - 3} width='14' height='12' rx='4' fill='none' stroke={ink} strokeWidth='2'/>;
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='A percentile picks a real request; the average can be a time no request took' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A percentile picks a real request; the average can be a time no request took</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>1,000 requests, fastest first, row by row. Grey took 50 ms, blue took 2 seconds.</text>
<g data-claude-anchor='requests'>{Array.from({ length: TOTAL }, (_, i) => <rect key={i} x={X(i + 1)} y={Y(i + 1)} width='8' height='6' rx='2' fill={timeOf(i + 1, slow) === SLOW ? accent : muted}/>)}</g>
<g data-claude-anchor='p50'>{ring(500)}<path d={`M${X(500) + 11} ${Y(500) + 3}H640`} fill='none' stroke={line} strokeWidth='1.5'/>
<text data-claude-text-id='p50-name' x='646' y={Y(500) + 1} fontWeight='600' fill={ink}>p50</text>
<text data-claude-text-id='p50-rank' x='646' y={Y(500) + 18} fontSize='12' fill={quiet}>the 500th</text></g>
<g data-claude-anchor='p99'>{ring(990)}<path d={`M${X(990) + 4} ${Y(990) + 9}V308`} fill='none' stroke={line} strokeWidth='1.5'/>
<text data-claude-text-id='p99-name' x={X(990) + 4} y='324' textAnchor='middle' fontWeight='600' fill={ink}>p99</text>
<text data-claude-text-id='p99-rank' x={X(990) + 4} y='341' textAnchor='middle' fontSize='12' fill={quiet}>the 990th</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Average ${ms(avg)}, p50 ${ms(p50)}, p99 ${ms(p99)}`}</div>
<label style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>Slow requests in 1,000<input type='range' style={{ width: 220 }} min='0' max='50' step='1' value={slow} onChange={e => setSlow(Number(e.target.value))}/><span style={{ minWidth: 24 }}>{slow}</span></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{slow === 0 && <span data-claude-text-id='say-none'>Every request takes 50 ms, so all three agree.</span>}
{slow > 0 && slow <= 10 && <span data-claude-text-id='say-few'>The 990th request is a fast one, so the p99 shows nothing wrong. The average is a time that no request took.</span>}
{slow > 10 && <span data-claude-text-id='say-many'>The 990th request is a slow one, so the p99 shows the problem. The average is a time that no request took.</span>}
</div>
</div>
</div>;
};
