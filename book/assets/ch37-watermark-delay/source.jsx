const CLICKS = [5, 20, 50, 65, 55, 72, 40, 85, 30, 110];
const run = (delay, late) => { let mark = -999, newest = -999, count = 0, sent = false; return CLICKS.map(t => { const was = mark, own = t < 60, gone = own && was >= 60 + late; if (own && !gone) count += 1; const fixed = own && !gone && sent, leads = t > newest; newest = Math.max(newest, t); mark = Math.max(mark, newest - delay); const fires = !sent && mark >= 60; if (fires) sent = true; return { t, was, mark, own, gone, fixed, leads, fires, count }; }); };
const clock = t => `9:0${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const X = t => 104 + t * 3.9, Y = i => 104 + i * 23;
const stairs = rows => { let d = ''; rows.forEach((r, i) => { if (r.mark < 0) return; if (d === '') d = `M${X(0)} ${Y(i) + 11.5}`; d += `H${X(r.mark)}V${Y(i + 1) + 11.5}`; }); return d; };
export default () => {
const [delay, setDelay] = useState(10);
const [fix, setFix] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const calm = delay === 30, late = fix && !calm ? 30 : 0, rows = run(delay, late), fired = rows.find(r => r.fires), dropped = rows.filter(r => r.gone).length, last = rows.at(-1).count;
const word = r => r.fires ? `9:00 fires: ${r.count}` : r.gone ? 'dropped' : r.fixed ? `corrected: ${r.count}` : '';
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const end = Y(10) + 11.5;
return <div>
<svg viewBox='0 0 760 374' role='img' aria-label='The watermark decides when the 9:00 count goes out, and which clicks come too late' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The watermark decides when the 9:00 count goes out, and which clicks come too late</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Across: when a click happened. Down: the order they arrived. Blue staircase: the watermark.</text>
<g data-claude-anchor='nine-window'><rect x={X(0)} y='88' width={X(60) - X(0)} height={end - 88} fill={tint}/><path d={`M${X(60)} 88V${end}`} stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='nine' x={X(0) + 8} y={end - 7} fontSize='12' fill={quiet}>the 9:00 window</text></g>
<g data-claude-anchor='axis' fontSize='12'>{[0, 30, 60, 90, 120].map(t => <text key={t} x={X(t)} y='80' textAnchor='middle' fill={quiet}>{clock(t)}</text>)}</g>
{late > 0 && <g data-claude-anchor='lateness'><path d={`M${X(90)} 88V${end}`} stroke={quiet} strokeWidth='1.5' strokeDasharray='4 4'/><text data-claude-text-id='fixes-end' x={X(90) - 8} y={end - 7} textAnchor='end' fontSize='12' fill={ink}>corrections end</text></g>}
<g data-claude-anchor='clicks'>{rows.map((r, i) => <g key={r.t}><text x='24' y={Y(i) + 4} fontSize='12' fill={r.own ? ink : quiet}>{clock(r.t)}</text>{r.leads && delay > 0 && r.mark >= 0 && <path d={`M${X(r.t)} ${Y(i)}V${Y(i) + 11.5}H${X(r.mark)}`} fill='none' stroke={quiet} strokeWidth='1' strokeDasharray='2 3'/>}{r.gone ? <path d={`M${X(r.t) - 5} ${Y(i) - 5}l10 10m0 -10l-10 10`} stroke={bad} strokeWidth='2.5' strokeLinecap='round'/> : <circle cx={X(r.t)} cy={Y(i)} r='5.5' fill={r.own ? accent : quiet}/>}{word(r) !== '' && <text x='592' y={Y(i) + 4} fontWeight='600' fill={ink}>{word(r)}</text>}</g>)}</g>
<g data-claude-anchor='watermark'><path d={stairs(rows)} fill='none' stroke={accent} strokeWidth='2.5'/><text data-claude-text-id='mark' x={X(110 - delay) + 9} y={end - 7} fontSize='12' fill={ink}>watermark</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${clock(fired.t)} makes 9:00 fire, with ${fired.count} of its 6 clicks. ${dropped > 0 ? `${dropped} dropped.` : last > fired.count ? `${last - fired.count === 1 ? 'One correction brings' : 'Corrections bring'} it to ${last}.` : 'None dropped.'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, marginRight: 16, whiteSpace: 'nowrap' }}>{`Delay: ${delay} s`}<input type='range' min='0' max='30' step='10' value={delay} onChange={e => setDelay(Number(e.target.value))} style={{ width: 180 }}/></label>
<button type='button' aria-pressed={!fix} disabled={calm} style={btn(!fix, calm)} onClick={() => setFix(false)}>Drop late clicks</button>
<button type='button' aria-pressed={fix} disabled={calm} style={btn(fix, calm)} onClick={() => setFix(true)}>Correct for 30 s</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!calm && late === 0 && delay < 20 && <span data-claude-text-id='say-drop'>Each red click happened in 9:00, but the watermark had passed 9:01 when it arrived.</span>}
{!calm && late === 0 && delay === 20 && <span data-claude-text-id='say-drop-20'>9:00:30 came after the watermark had passed 9:01. 9:00:40 was older than the watermark too, but 9:00 hadn't fired, so it counts.</span>}
{late > 0 && <span data-claude-text-id='say-fix'>9:00 stays open after it fires, and each late click sends a new count, until the watermark is 30 s past the window's end.</span>}
{calm && <span data-claude-text-id='say-calm'>Nothing is left to drop or correct. 9:00:40 and 9:00:30 were older than the watermark when they came, but 9:00 hadn't fired, so they count.</span>}
</div>
</div>
</div>;
};
