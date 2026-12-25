const TICKS = 1000, FROM = 450;
const wait = (t, len) => t >= FROM && t < FROM + len ? FROM + len - t + 1 : 1;
const openTest = len => Array.from({ length: TICKS }, (_, t) => ({ t, took: wait(t, len) }));
const closedTest = len => { const sent = []; let t = 0; while (t < TICKS) { const took = wait(t, len); sent.push({ t, took }); t += took; } return sent; };
const p99 = sent => sent.map(s => s.took).sort((a, b) => a - b).at(Math.ceil(0.99 * sent.length) - 1);
const secs = ticks => ticks < 100 ? `${ticks * 10} ms` : `${(ticks / 100).toFixed(2)} s`;
export default () => {
const [len, setLen] = useState(100);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const open = openTest(len), closed = closedTest(len), missing = open.filter(o => o.took > 1 && !closed.some(c => c.t === o.t));
const X = t => 72 + t * 0.664, Y = (took, base) => base - 4 - took * 0.5;
const dots = (list, base) => list.map(s => `M${X(s.t).toFixed(1)} ${Y(s.took, base).toFixed(1)}h0.01`).join('');
const panel = (base, list, extra) => <g><rect x={X(FROM)} y={base - 108} width={Math.max(0, len * 0.664)} height='108' fill={tint}/><path d={`M72 ${base}H736`} stroke={edge} strokeWidth='1.25'/><path d={`M72 ${Y(100, base)}H736`} stroke='var(--cds-chart-grid)'/><text x='64' y={Y(100, base) + 4} textAnchor='end' fontSize='12' fill={quiet}>1 s</text><text x='64' y={base} textAnchor='end' fontSize='12' fill={quiet}>10 ms</text>{extra}<path d={dots(list, base)} fill='none' stroke={accent} strokeWidth='3.2' strokeLinecap='round'/></g>;
const slow = list => list.filter(s => s.took > 1).length;
return <div>
<svg viewBox='0 0 760 396' role='img' aria-label='The closed test goes quiet exactly when the server is slow' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The closed test goes quiet exactly when the server is slow</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One dot for each request: the higher, the longer it took. The server is frozen in the grey band.</text>
<g data-claude-anchor='open-model'><text data-claude-text-id='open' x='24' y='84' fontWeight='600' fill={ink}>Open: 100 a second, whatever happens</text>{panel(206, open, null)}</g>
<g data-claude-anchor='closed-model'><text data-claude-text-id='closed' x='24' y='242' fontWeight='600' fill={ink}>Closed: one user, who waits for each answer</text>{panel(364, closed, missing.length > 0 ? <path d={dots(missing, 364)} fill='none' stroke={edge} strokeWidth='2.6' strokeLinecap='round'/> : null)}{closed.filter(s => s.took > 1).map(s => <circle key={s.t} cx={X(s.t)} cy={Y(s.took, 364)} r='5' fill={accent}/>)}{missing.length > 0 && <text x={X(FROM) - 12} y={len > 55 && len < 100 ? 302 : Y(len, 364) + (len > 150 ? 4 : -8)} textAnchor='end' fill={ink}>1 request was caught</text>}{missing.length > 0 && <text x={X(FROM + len) + 12} y='292' fill={ink}>{`the ${missing.length} grey ones were never sent`}</text>}</g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t0' x='72' y='384' fill={quiet}>0 s</text><text data-claude-text-id='t5' x={X(500)} y='384' textAnchor='middle' fill={quiet}>5 s</text><text data-claude-text-id='t10' x='736' y='384' textAnchor='end' fill={quiet}>10 s</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{`Open: ${open.length.toLocaleString('en-US')} sent, ${slow(open)} slow, p99 ${secs(p99(open))}`}</div>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Closed: ${closed.length.toLocaleString('en-US')} sent, ${slow(closed)} slow, p99 ${secs(p99(closed))}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`The freeze: ${(len / 100).toFixed(1)} s`}<input type='range' min='0' max='200' step='10' value={len} onChange={e => setLen(Number(e.target.value))} style={{ width: 220 }}/></label>
<div style={{ minHeight: 42, marginTop: 12 }}>{len === 0 && <span data-claude-text-id='say-0'>With no freeze, both tests send the same 1,000 requests, and the p99s agree.</span>}{len > 0 && <span data-claude-text-id='say'>However long the freeze, the closed test meets it with one request. The server here answers everyone who waited as soon as it wakes.</span>}</div>
</div>
</div>;
};
