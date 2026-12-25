const EVERY = 5, THREADS = 4;
const onPool = (n, hash) => { const free = Array.from({ length: THREADS }, () => 0); return Array.from({ length: n }, (_, i) => { const at = Math.min(...free), row = free.indexOf(at), start = Math.max(at, i * EVERY); free.splice(row, 1, start + hash); return { i, row, start, end: start + hash }; }); };
const onMain = (n, hash) => { let free = 0; return Array.from({ length: n }, (_, i) => { const start = Math.max(free, i * EVERY); free = start + hash; return { i, start, end: free }; }); };
const total = jobs => Math.max(...jobs.map(j => j.end));
export default () => {
const [hash, setHash] = useState(25);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const pool = onPool(8, hash), main = onMain(8, hash), all = onPool(40, hash), last = total(onMain(40, hash));
const rowEnd = (jobs, k) => total(jobs.filter(j => j.row === k));
const rest = (y, from, to, color) => <rect x={X(from)} y={y + 1.5} width={Math.max(0, Math.min(735.5, X(to)) - X(from))} height={r - 3} fill={color} fillOpacity='0.12'/>;
const X = ms => 136 + ms * 1.74, r = 20;
const lane = y => <rect x='136' y={y} width='600' height={r} fill='none' stroke={edge} strokeWidth='1'/>;
const job = (j, y, color) => <g key={j.i}><rect x={X(j.start) + 0.75} y={y + 1.5} width={hash * 1.74 - 1.5} height={r - 3} rx='3' fill={color} fillOpacity='0.2' stroke={color} strokeWidth='1.5'/><text x={(X(j.start) + X(j.end)) / 2} y={y + 14.5} textAnchor='middle' fontSize='12' fill={ink}>{j.i + 1}</text></g>;
const arrivals = y => all.map(j => <path key={j.i} d={`M${X(j.i * EVERY)} ${y - 9}v7`} stroke={ink} strokeWidth='1.5' fill='none'/>);
const secs = ms => `${(ms / 1000).toFixed(2)} s`;
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='The same hashes: on the pool they overlap, on the main thread they line up' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The same hashes: on the pool they overlap, on the main thread they line up</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>40 sign-ins, 5 ms apart. A tick is one arriving, a box is one of the first 8 hashes, and the tint is the rest.</text>
<g data-claude-anchor='async'><text data-claude-text-id='async' x='24' y='84' fontWeight='600' fill={ink}>scrypt</text>{arrivals(104)}{lane(104)}<text data-claude-text-id='main-1' x='24' y='119' fill={ink}>main thread</text>{all.map(j => <rect key={j.i} x={X(j.i * EVERY)} y='105.5' width='2.5' height={r - 3} fill={accent}/>)}<text data-claude-text-id='free' x='560' y='119' fontSize='12' fill={quiet}>free for other requests</text>
{[0, 1, 2, 3].map(k => <g key={k}>{lane(134 + k * 24)}<text x='24' y={149 + k * 24} fill={quiet}>{`pool, thread ${k + 1}`}</text>{rest(134 + k * 24, rowEnd(pool, k), rowEnd(all, k), accent)}</g>)}{pool.map(j => job(j, 134 + j.row * 24, accent))}</g>
<g data-claude-anchor='sync'><text data-claude-text-id='sync' x='24' y='264' fontWeight='600' fill={ink}>scryptSync</text><text x='136' y='264' fontSize='12' fill={quiet}>{`hashes 9 to 40 follow with no gap, until ${secs(last)}`}</text>{arrivals(284)}{lane(284)}{rest(284, total(main), last, bad)}<text data-claude-text-id='main-2' x='24' y='299' fill={ink}>main thread</text>{main.map(j => job(j, 284, bad))}</g>
<g data-claude-anchor='axis' fontSize='12'>{[0, 100, 200, 300].map(ms => <text key={ms} x={X(ms)} y='330' textAnchor='middle' fill={quiet}>{ms === 0 ? '0' : `${ms} ms`}</text>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`All 40 sign-ins: ${secs(total(onPool(40, hash)))} on the pool, ${secs(total(onMain(40, hash)))} on the main thread`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`One hash takes ${hash} ms`}<input type='range' min='25' max='42' step='1' value={hash} onChange={e => setHash(Number(e.target.value))} style={{ width: 200 }}/></label>
<div style={{ minHeight: 62, marginTop: 12 }}><span data-claude-text-id='say'>In red, nothing else runs: a request that arrives now can wait for most of the line. This is the schedule alone. The real demo, with its own overhead, took 0.3 to 0.5 s and 1.0 to 1.7 s.</span></div>
</div>
</div>;
};
