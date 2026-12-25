const LEVELS = [50, 60, 70, 80, 90, 95];
const dice = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const sample = (busy, seed) => {
  const roll = dice(seed), draw = () => -Math.log(1 - roll()), rows = [];
  let came = 0, free = Math.max(0, (Math.log(busy) + draw()) / (1 - busy));
  for (let i = 0; i < 20; i++) { const start = Math.max(came, free); free = start + draw(); rows.push({ came, start, end: free }); came += draw() / busy; }
  return rows;
};
const even = busy => Array.from({ length: 20 }, (_, i) => ({ came: i / busy, start: i / busy, end: i / busy + 1 }));
const waited = rows => rows.reduce((s, r) => s + r.start - r.came, 0);
const worked = rows => rows.reduce((s, r) => s + r.end - r.start, 0);
const together = (busy, draws) => { let wait = 0, work = 0; for (let seed = 1; seed <= draws; seed++) { const rows = sample(busy, seed); wait += waited(rows); work += worked(rows); } return wait / work; };
const spanOf = rows => { let span = 50; while (span < rows.at(19).end) span *= 2; return span; };
const longRun = busy => busy / (1 - busy);
export default () => {
const [level, setLevel] = useState(2);
const [draws, setDraws] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const pct = LEVELS.at(level), busy = pct / 100, right = sample(busy, draws), here = waited(right) / worked(right), mean = longRun(busy);
const span = spanOf(right), u = 380 / span;
const Y = i => 104 + i * 11;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
const rows = (list, x0) => list.map((r, i) => <g key={i}>{r.start > r.came && <rect x={x0 + r.came * u} y={Y(i) + 2} width={(r.start - r.came) * u} height='4' fill={edge}/>}<rect x={x0 + r.start * u} y={Y(i)} width={Math.max(1.5, (r.end - r.start) * u)} height='8' rx='1' fill={accent}/></g>);
return <div>
<svg viewBox='0 0 760 390' role='img' aria-label='When requests come at random, they queue long before the server is full' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>When requests come at random, they queue long before the server is full</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each row is one request, and time runs right: grey while it waits, blue while the server works on it.</text>
<g data-claude-anchor='even'><text data-claude-text-id='even' x='24' y='88' fontWeight='600' fill={ink}>Evenly spaced, equal work</text>{rows(even(busy), 24)}<text data-claude-text-id='even-wait' x='24' y='346' fill={ink}>Nobody waits</text></g>
<g data-claude-anchor='scale'><path d={`M24 357V367M24 362H${24 + 10 * u}M${24 + 10 * u} 357V367`} fill='none' stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='scale' x={32 + 10 * u} y='366' fontSize='12' fill={quiet}>10 average requests' work</text></g>
<g data-claude-anchor='random'><text data-claude-text-id='random' x='356' y='88' fontWeight='600' fill={ink}>At random times, of random sizes</text>{rows(right, 356)}<text x='356' y='346' fill={ink}>{here < 0.05 ? 'These 20 hardly waited' : `These 20 waited ${here.toFixed(1)} times as long as their work`}</text><text x='356' y='366' fill={ink}>{draws === 1 ? `One draw so far. The average in the long run: ${mean.toFixed(1)} times` : `Average of ${draws.toLocaleString('en-US')} draws: ${together(busy, draws).toFixed(1)} times. In the long run: ${mean.toFixed(1)}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`At ${pct}% busy, random requests wait ${level === 0 ? 'as long as' : `${mean.toFixed(1).replace('.0', '')} times as long as`} their work takes, on average`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}>{`Busy: ${pct}%`}<input type='range' min='0' max='5' step='1' value={level} aria-valuetext={`${pct}%`} onChange={e => setLevel(Number(e.target.value))} style={{ width: 220 }}/></label>
<button type='button' style={btn} onClick={() => setDraws(d => d + 1)}>Draw again</button>
<button type='button' style={btn} onClick={() => setDraws(d => d + 1000)}>1,000 more draws</button>
</div>
<div style={{ minHeight: 84, marginTop: 12 }}><span data-claude-text-id='say'>Both servers are equally busy over time. On the right, requests bunch up and some take far longer than others, and a server can't save up its quiet moments for either. One draw of 20 can wait far less than the average, or far more.</span>{right.at(0).start * u > 1 && <span data-claude-text-id='say-first'> Here the first row already waits, behind earlier requests.</span>}{span > 50 && <span>{` This draw runs long, so both sides are drawn at ${span === 100 ? 'half' : span === 200 ? 'a quarter of' : 'an eighth of'} the scale.`}</span>}</div>
</div>
</div>;
};
