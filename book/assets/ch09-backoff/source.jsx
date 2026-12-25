const JOBS = 50, RETRIES = 4, BIN = 0.25, BINS = 61;
const seeded = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const times = random => Array.from({ length: JOBS }, () => { let at = 0; return Array.from({ length: RETRIES }, (_, n) => { at += random() * 2 ** n; return at; }); }).flat();
const perBin = list => Array.from({ length: BINS }, (_, b) => list.filter(t => Math.min(BINS - 1, Math.floor(t / BIN)) === b).length);
export default () => {
const [seed, setSeed] = useState(8);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const same = perBin(times(() => 1)), spread = perBin(times(seeded(seed)));
const W = 712 / BINS, X = t => 24 + t / BIN * W;
const dots = (bins, base, fill) => bins.flatMap((c, b) => Array.from({ length: c }, (_, j) => <circle key={`${b}-${j}`} cx={24 + b * W + 3 + (j % 2) * 5.4} cy={base - 4 - Math.floor(j / 2) * 5.4} r='2.3' fill={fill}/>));
const axis = y => <path d={`M24 ${y}H736`} stroke={edge} strokeWidth='1.25' fill='none'/>;
const tick = (t, base) => <text key={t} x={X(t) + W / 2} y={base + 18} textAnchor='middle' fontSize='12' fill={quiet}>{`${t} s`}</text>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 420' role='img' aria-label='Without randomness, every retry is a crowd of its own' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Without randomness, every retry is a crowd of its own</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>50 jobs fail together at second 0 and keep failing. A dot is one retry, and a taller stack a bigger burst.</text>
<g data-claude-anchor='no-randomness'><text data-claude-text-id='row-same' x='24' y='84' fontWeight='600' fill={ink}>No randomness: waits of exactly 1, 2, 4 and 8 s</text>{dots(same, 246, quiet)}{axis(246)}{[1, 3, 7, 15].map(t => tick(t, 246))}</g>
<g data-claude-anchor='full-jitter'><text data-claude-text-id='row-jitter' x='24' y='304' fontWeight='600' fill={ink}>With randomness: waits of 0 to 1, 0 to 2, 0 to 4 and 0 to 8 s</text>{dots(spread, 392, accent)}{axis(392)}{[1, 3, 7, 15].map(t => tick(t, 392))}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Most retries in a quarter of a second: ${Math.max(...same)} without randomness, ${Math.max(...spread)} with it`}</div>
<div style={{ display: 'flex', fontSize: 13 }}><button type='button' style={btn} onClick={() => setSeed(n => n + 1)}>Draw the waits again</button></div>
<div style={{ minHeight: 42, marginTop: 12 }}><span data-claude-text-id='say'>If the service comes back in these 15 seconds, the next stack in the top row hits it all at once. With randomness, most draws put 17 to 26 retries in the busiest quarter of a second.</span></div>
</div>
</div>;
};
