const STEP_AT = 10, LIMIT = 10, END = 45;
const reading = (t, back) => t < STEP_AT ? t : t - back;
const answer = back => ({ errors: Math.max(0, back - LIMIT), waits: Math.min(back, LIMIT) });
export default () => {
const [back, setBack] = useState(15);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const a = answer(back), t1 = STEP_AT + a.errors, t2 = STEP_AT + back;
const X = t => 64 + t * 14.9, Y = r => 256 - (r + 20) * 2.7;
const bar = (from, to, color, plain) => <rect x={X(from)} y='276' width={X(to) - X(from)} height='28' fill={color} fillOpacity={plain ? 1 : 0.14} stroke={plain ? edge : color} strokeWidth={plain ? 1.25 : 2}/>;
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='A small step back makes callers wait, and a big one gives them errors first' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A small step back makes callers wait, and a big one gives them errors first</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Right: real time. Up: the time the machine's clock shows. Dashed: the time in the last ID.</text>
<g data-claude-anchor='limit'><rect x={X(STEP_AT)} y={Y(10)} width={X(t2) - X(STEP_AT)} height={Y(0) - Y(10)} fill={tint}/><path d={`M${X(STEP_AT)} ${Y(10)}H${X(t2)}`} stroke={ink} strokeWidth='1.5' strokeDasharray='4 4'/><text data-claude-text-id='last' x={X(STEP_AT) - 6} y={Y(10) - 8} textAnchor='end' fill={ink}>the last ID's time</text><text data-claude-text-id='limit' x={X(STEP_AT) - 6} y={Y(0) + 4} textAnchor='end' fontSize='12' fill={quiet}>10 ms before it</text></g>
<g data-claude-anchor='guides'>{[STEP_AT, t1, t2].map((t, i) => <path key={i} d={`M${X(t)} ${Y(reading(t, back))}V276`} stroke={edge} strokeWidth='1.25'/>)}</g>
<g data-claude-anchor='clock'><path d={`M${X(0)} ${Y(0)}L${X(STEP_AT)} ${Y(STEP_AT)}V${Y(STEP_AT - back)}L${X(END)} ${Y(END - back)}`} fill='none' stroke={accent} strokeWidth='2'/></g>
<g data-claude-anchor='callers'><text data-claude-text-id='callers' x={X(0)} y='266' fontSize='12' fill={quiet}>what a caller gets</text>{bar(t1, t2, tint, true)}{bar(0, STEP_AT, accent, false)}{bar(t2, END, accent, false)}{a.errors > 0 && bar(STEP_AT, t1, bad, false)}<text data-claude-text-id='ids-before' x={X(5)} y='294' textAnchor='middle' fill={ink}>IDs</text><text data-claude-text-id='ids-after' x={X((t2 + END) / 2)} y='294' textAnchor='middle' fill={ink}>IDs</text>{a.errors > 0 && <text x={a.errors > 3 ? X(STEP_AT + a.errors / 2) : X(t1)} y={a.errors > 3 ? 294 : 322} textAnchor={a.errors > 3 ? 'middle' : 'end'} fontWeight='600' fill={ink}>errors</text>}<text x={a.waits > 3 ? X(t1 + a.waits / 2) : X(t1)} y={a.waits > 3 ? 294 : 322} textAnchor={a.waits > 3 ? 'middle' : 'start'} fontWeight='600' fill={ink}>a wait</text></g>
<g data-claude-anchor='time' fontSize='12'>{[0, 10, 20, 30, 40].map(t => <text key={t} x={X(t)} y='342' textAnchor='middle' fill={quiet}>{t === 0 ? '0 ms' : t}</text>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{a.errors > 0 ? `${back} ms back: errors for ${a.errors} ms, then a wait of up to 10 ms` : `${back} ms back: a wait of up to ${back} ms, and no errors`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Steps back by: ${back} ms`}<input type='range' min='1' max='30' step='1' value={back} onChange={e => setBack(Number(e.target.value))} style={{ width: 220 }}/></label>
<div style={{ minHeight: 62, marginTop: 12 }}>
{a.errors > 0 && <span data-claude-text-id='say-big'>Callers get errors until the clock is within 10 ms of the last ID's time, the grey band. From there on, they wait. Errors don't bring the next ID any sooner.</span>}
{a.errors === 0 && <span data-claude-text-id='say-small'>The clock lands inside the grey band, within 10 ms of the last ID's time, so callers only wait for the next ID.</span>}
<span>{` It comes ${back} ms after the step, when the clock is back.`}</span>
</div>
</div>
</div>;
};
