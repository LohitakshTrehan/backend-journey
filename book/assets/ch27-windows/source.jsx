const LIMIT = 10, MINUTE = 60, FIRST = 59;
const fixedWindow = (s, t) => { const k = Math.floor(t / MINUTE), n = s.k === k ? s.n : 0; return n + 1 > LIMIT ? { ...s, k, n } : { ...s, k, n: n + 1, passed: s.passed + 1 }; };
const slidingLog = (s, t) => { const log = s.log.filter(x => x > t - MINUTE); return log.length >= LIMIT ? { ...s, log } : { ...s, log: [...log, t], passed: s.passed + 1 }; };
const slidingCounter = (s, t) => { const k = Math.floor(t / MINUTE), n = s.k === k ? s.n : 0, before = s.k === k ? s.before : s.k === k - 1 ? s.n : 0; return before * (MINUTE - (t - k * MINUTE)) / MINUTE + n + 1 > LIMIT ? { ...s, k, n, before } : { ...s, k, n: n + 1, before, passed: s.passed + 1 }; };
const tokenBucket = (s, t) => { const tokens = Math.min(LIMIT, s.tokens + (t - s.ts) * LIMIT / MINUTE); return tokens < 1 ? { ...s, tokens, ts: t } : { ...s, tokens: tokens - 1, ts: t, passed: s.passed + 1 }; };
const take = (way, s, t) => way === 'fixed' ? fixedWindow(s, t) : way === 'log' ? slidingLog(s, t) : way === 'counter' ? slidingCounter(s, t) : tokenBucket(s, t);
const burst = (way, from, t) => Array.from({ length: LIMIT }).reduce(s => take(way, s, t), { ...from, passed: 0 });
const passed = (way, t) => burst(way, burst(way, { k: -1, n: 0, before: 0, log: [], tokens: LIMIT, ts: 0 }, FIRST), t).passed;
const clock = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
export default () => {
const [at, setAt] = useState(61);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', grid = 'var(--cds-chart-grid)';
const X = t => 236 + (t - 50) * 6.6, base = i => 160 + i * 78, late = at > 100;
const area = (way, y) => Array.from({ length: 66 }, (_, k) => FIRST + k).map(t => ({ t, n: passed(way, t) })).filter(r => r.n > 0).map(r => `M${X(r.t).toFixed(1)} ${y}v${-r.n * 6}h6.6v${r.n * 6}z`).join('');
const column = (t, n, y) => Array.from({ length: LIMIT }, (_, k) => k < n ? <circle key={k} cx={X(t)} cy={y - 4 - k * 6} r='2.7' fill={accent}/> : <circle key={k} cx={X(t)} cy={y - 4 - k * 6} r='2.1' fill='none' stroke={bad} strokeWidth='1.3'/>);
const row = (way, i) => { const y = base(i), n = passed(way, at); return <g><path d={area(way, y)} fill={tint}/><path d={`M${X(50)} ${y}H${X(125)}`} stroke={edge} strokeWidth='1.25'/>{column(FIRST, LIMIT, y)}{column(at, n, y)}<text x='24' y={y - 4} fill={ink}>{`second ten: ${n} passed`}</text></g>; };
const counts = ['fixed', 'log', 'counter', 'bucket'].map(way => passed(way, at));
return <div>
<svg viewBox='0 0 760 440' role='img' aria-label='The same two bursts: only the fixed window forgets at 1:00' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The same two bursts: only the fixed window forgets at 1:00</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue requests passed, red were refused. Grey: how many of the second ten would pass if sent then.</text>
<path d={`M${X(60)} 92V${base(3)}M${X(120)} 92V${base(3)}`} stroke={grid}/>
<g data-claude-anchor='bursts' fontSize='12'><text data-claude-text-id='first-ten' x={X(FIRST) - 1} y='84' textAnchor='end' fill={ink}>first ten, 0:59</text><text x={late ? X(at) + 4 : X(at) + 3} y='84' textAnchor={late ? 'end' : 'start'} fill={ink}>{`second ten, ${clock(at)}`}</text></g>
<g data-claude-anchor='fixed'><text data-claude-text-id='fixed-name' x='24' y={base(0) - 42} fontWeight='600' fill={ink}>Fixed window</text><text data-claude-text-id='fixed-note' x='24' y={base(0) - 24} fontSize='12' fill={quiet}>10 in each clock minute</text>{row('fixed', 0)}</g>
<g data-claude-anchor='log'><text data-claude-text-id='log-name' x='24' y={base(1) - 42} fontWeight='600' fill={ink}>Sliding log</text><text data-claude-text-id='log-note' x='24' y={base(1) - 24} fontSize='12' fill={quiet}>10 in the last 60 s</text>{row('log', 1)}</g>
<g data-claude-anchor='sliding'><text data-claude-text-id='sliding-name' x='24' y={base(2) - 42} fontWeight='600' fill={ink}>Sliding-window counter</text><text data-claude-text-id='sliding-note' x='24' y={base(2) - 24} fontSize='12' fill={quiet}>an estimate of the last 60 s</text>{row('counter', 2)}</g>
<g data-claude-anchor='bucket'><text data-claude-text-id='bucket-name' x='24' y={base(3) - 42} fontWeight='600' fill={ink}>Token bucket</text><text data-claude-text-id='bucket-note' x='24' y={base(3) - 24} fontSize='12' fill={quiet}>holds 10, gains 1 every 6 s</text>{row('bucket', 3)}</g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t50' x={X(50)} y={base(3) + 18} fill={quiet}>0:50</text><text data-claude-text-id='t60' x={X(60)} y={base(3) + 18} textAnchor='middle' fill={quiet}>1:00</text><text data-claude-text-id='t90' x={X(90)} y={base(3) + 18} textAnchor='middle' fill={quiet}>1:30</text><text data-claude-text-id='t120' x={X(120)} y={base(3) + 18} textAnchor='middle' fill={quiet}>2:00</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Of the second ten, from the top: ${counts.slice(0, 3).join(', ')} and ${counts.at(3)} passed`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Second burst at ${clock(at)}`}<input type='range' min='60' max='121' step='1' value={at} onChange={e => setAt(Number(e.target.value))} style={{ width: 260 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{at < 65 && <span data-claude-text-id='say-turn'>A new clock minute began at 1:00, so the fixed window counts from zero again. The other three still hold the first ten against this client.</span>}
{at >= 65 && at < 119 && <span data-claude-text-id='say-bits'>The counter and the bucket make room for one more every 6 seconds. The log counts all ten until they are a minute old.</span>}
{at === 119 && <span data-claude-text-id='say-minute'>The first ten are exactly a minute old, so the log drops them all at once. The counter still counts 0.17 of a request, so nine fit.</span>}
{at > 119 && <span data-claude-text-id='say-clear'>The first ten are more than a minute old, and no way of counting holds them against the client any more.</span>}
</div>
</div>
</div>;
};
