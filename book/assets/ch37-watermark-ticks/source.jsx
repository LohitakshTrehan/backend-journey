const CLICKS = [5, 20, 50, 65, 55, 72, 40, 85, 30, 110];
const run = (delay, every) => { let mark = -999, newest = -999, count = 0, sent = false; return CLICKS.map((t, i) => { const was = mark, own = t < 60, gone = own && was >= 60; if (own && !gone) count += 1; newest = Math.max(newest, t); const moves = (i + 1) % every === 0; if (moves) mark = Math.max(mark, newest - delay); const fires = !sent && mark >= 60; if (fires) sent = true; return { t, was, mark, own, gone, moves, fires, count }; }); };
const clock = t => `9:0${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const X = t => 104 + t * 3.9, Y = i => 102 + i * 20;
const stairs = rows => { let d = ''; rows.forEach((r, i) => { if (r.mark < 0) return; if (d === '') d = `M${X(0)} ${Y(i) + 10}`; d += `H${X(r.mark)}V${Y(i + 1) + 10}`; }); return d; };
const wide = n => n * 0.1;
export default () => {
const [every, setEvery] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const rows = run(10, every), fired = rows.find(r => r.fires), dropped = rows.filter(r => r.gone).length, end = Y(10) + 10;
const word = r => r.fires ? `9:00 fires: ${r.count}` : r.gone ? 'dropped' : '';
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const count = (n, y) => <g>{n > 0 && <rect x='252' y={y - 12} width={wide(n)} height='15' rx='2' fill={bad} fillOpacity='0.14' stroke={bad} strokeWidth='1.5'/>}<text x={260 + wide(n)} y={y} fontWeight='600' fill={ink}>{n.toLocaleString('en-US')}</text></g>;
return <div>
<svg viewBox='0 0 760 480' role='img' aria-label='Same clicks, same delay: how often the watermark moves changes the count' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Same clicks, same delay: how often the watermark moves changes the count</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The ten clicks from the watermark section, with a delay of 10 s. The blue staircase is the watermark.</text>
<g data-claude-anchor='nine-window'><rect x={X(0)} y='88' width={X(60) - X(0)} height={end - 88} fill={tint}/><path d={`M${X(60)} 88V${end}`} stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='nine' x={X(0) + 8} y={end - 5} fontSize='12' fill={quiet}>the 9:00 window</text></g>
<g data-claude-anchor='axis' fontSize='12'>{[0, 30, 60, 90, 120].map(t => <text key={t} x={X(t)} y='80' textAnchor='middle' fill={quiet}>{clock(t)}</text>)}</g>
<g data-claude-anchor='clicks'>{rows.map((r, i) => <g key={r.t}><text x='24' y={Y(i) + 4} fontSize='12' fill={r.own ? ink : quiet}>{clock(r.t)}</text>{r.gone ? <path d={`M${X(r.t) - 5} ${Y(i) - 5}l10 10m0 -10l-10 10`} stroke={bad} strokeWidth='2.5' strokeLinecap='round'/> : <circle cx={X(r.t)} cy={Y(i)} r='5.5' fill={r.own ? accent : quiet}/>}{word(r) !== '' && <text x='592' y={Y(i) + 4} fontWeight='600' fill={ink}>{word(r)}</text>}</g>)}</g>
<g data-claude-anchor='watermark'><path d={stairs(rows)} fill='none' stroke={accent} strokeWidth='2.5'/><text data-claude-text-id='mark' x={X(100) + 9} y={end - 5} fontSize='12' fill={ink}>watermark</text></g>
<g data-claude-anchor='lab-runs'><text data-claude-text-id='runs' x='24' y='352' fontWeight='600' fill={ink}>Dropped in the lab's own runs, of 100,000 clicks, by when the watermark moves</text>
<text data-claude-text-id='go' x='24' y='380' fill={ink}>Go: after every event</text>{count(3724, 380)}<text data-claude-text-id='flink-1' x='24' y='404' fill={ink}>Flink: every millisecond</text>{count(2723, 404)}<text data-claude-text-id='flink-200' x='24' y='428' fill={ink}>Flink: every 200 ms, its default</text>{count(197, 428)}<text data-claude-text-id='batch' x='24' y='452' fill={ink}>Batch: reads everything first</text>{count(0, 452)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${clock(fired.t)} makes 9:00 fire, with ${fired.count} of its 6 clicks. ${dropped > 0 ? `${dropped} dropped.` : 'None dropped.'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={every === 1} style={btn(every === 1)} onClick={() => setEvery(1)}>After every click (the lab)</button>
<button type='button' aria-pressed={every === 5} style={btn(every === 5)} onClick={() => setEvery(5)}>After every five clicks</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{every === 5 && <span data-claude-text-id='say-five'>Flink moves its watermark on a timer, so many clicks can pass between two ticks. Here five do. 9:00:40 and 9:00:30 arrive while the watermark stands at 9:00:55, so 9:00 is still open.</span>}
{every === 1 && <span data-claude-text-id='say-one'>The watermark follows each click, and 9:01:12 already takes it past 9:01. 9:00:40 and 9:00:30 arrive after that.</span>}
</div>
</div>
</div>;
};
