const BUCKETS = [{ from: 0, to: 5, n: 60 }, { from: 5, to: 10, n: 35 }, { from: 10, to: 25, n: 5 }];
const find = p => { let before = 0; for (const b of BUCKETS) { if (p <= before + b.n) return { ...b, nth: p - before, at: b.from + (p - before) / b.n * (b.to - b.from) }; before += b.n; } return null; };
const ticks = BUCKETS.flatMap(b => Array.from({ length: b.n }, (_, i) => b.from + (i + 1) / b.n * (b.to - b.from)));
export default () => {
const [p, setP] = useState(99);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const X = ms => 24 + ms * 28.48, f = find(p), num = v => Number.isInteger(v) ? `${v}` : v.toFixed(1);
const mid = b => (X(b.from) + X(b.to)) / 2;
return <div>
<svg viewBox='0 0 760 236' role='img' aria-label='A histogram knows the bucket, and guesses the place inside it' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A histogram knows the bucket, and guesses the place inside it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>100 requests in three buckets. A tick is where Prometheus assumes each one was: evenly spread.</text>
<g data-claude-anchor='buckets'>{BUCKETS.map(b => { const on = b.from === f.from; return <g key={b.from}><rect x={X(b.from) + 1.5} y='100' width={X(b.to) - X(b.from) - 3} height='64' rx='6' fill={on ? accent : 'none'} fillOpacity='0.12' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text x={mid(b)} y='88' textAnchor='middle' fontWeight='600' fill={ink}>{`${b.n} requests`}</text></g>; })}</g>
<path d={ticks.map(t => `M${X(t) - 1.5} 122V142`).join('')} fill='none' stroke={quiet} strokeWidth='1'/>
<g data-claude-anchor='marker'><path d={`M${X(f.at) - 1.5} 108V178`} fill='none' stroke={accent} strokeWidth='3'/><text x={Math.max(60, Math.min(X(f.at), 700))} y='196' textAnchor='middle' fontWeight='600' fill={ink}>{`p${p}: ${num(f.at)} ms`}</text></g>
<g data-claude-anchor='bounds' fontSize='12'><text data-claude-text-id='b0' x={X(0)} y='220' fill={quiet}>0</text><text data-claude-text-id='b5' x={X(5)} y='220' textAnchor='middle' fill={quiet}>5 ms</text><text data-claude-text-id='b10' x={X(10)} y='220' textAnchor='middle' fill={quiet}>10 ms</text><text data-claude-text-id='b25' x={X(25)} y='220' textAnchor='end' fill={quiet}>25 ms</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Reported: ${num(f.at)} ms. True value: anything from ${f.from} to ${f.to} ms`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Percentile: p${p}`}<input type='range' min='1' max='99' step='1' value={p} onChange={e => setP(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{`Request ${p} of 100, counted from the fastest, is number ${f.nth} of the ${f.n} in its bucket: ${f.from} + ${f.nth}/${f.n} × ${f.to - f.from} = ${num(f.at)} ms.`}</div>
</div>
</div>;
};
