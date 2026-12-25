const BASE = 100, DONE = 400, EACH = 0.04, START = 10, END = 40, LAST = 70;
const waiting = (t, spike) => { const grows = Math.max(0, spike - DONE), most = grows * (END - START); return t <= START ? 0 : t <= END ? grows * (t - START) : Math.max(0, most - (DONE - BASE) * (t - END)); };
const took = (t, spike) => EACH + waiting(t, spike) / DONE;
const drained = spike => waiting(END, spike) / (DONE - BASE);
export default () => {
const [spike, setSpike] = useState(500);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', grid = 'var(--cds-chart-grid)';
const X = t => 76 + t * 9.4, R = n => 150 - n * 0.1, Y = s => 372 - s * 10.8, over = spike > DONE, peak = took(END, spike);
return <div>
<svg viewBox='0 0 760 416' role='img' aria-label='Past 400 a second, every second of the spike makes the next request slower' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Past 400 a second, every second of the spike makes the next request slower</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One copy that can finish 400 requests a second, 40 ms each. The spike lasts 30 s, the grey band.</text>
<path d={`M${X(START)} 64H${X(END)}V150H${X(START)}zM${X(START)} 194H${X(END)}V${Y(0) + 4}H${X(START)}z`} fill={tint}/>
<g data-claude-anchor='arrivals'><text data-claude-text-id='arriving' x='24' y='80' fontWeight='600' fill={ink}>Arriving</text>
<path d={`M${X(0)} ${R(DONE)}H${X(LAST)}`} stroke={edge} strokeWidth='1.25' strokeDasharray='5 4'/><text data-claude-text-id='finishes' x='734' y={R(DONE) - 6} textAnchor='end' fontSize='12' fill={quiet}>it can finish 400 a second</text>
<path d={`M${X(0)} ${R(0)}H${X(LAST)}`} stroke={edge} strokeWidth='1.25'/>
<path d={`M${X(0)} ${R(BASE)}H${X(START)}V${R(spike)}H${X(END)}V${R(BASE)}H${X(LAST)}`} fill='none' stroke={line} strokeWidth='2'/>
<text x={X(25)} y={over ? R(spike) - 5 : R(spike) + 15} textAnchor='middle' fontSize='12' fill={ink}>{`${spike} a second`}</text><text data-claude-text-id='usual' x='734' y={R(BASE) - 6} textAnchor='end' fontSize='12' fill={quiet}>100 a second</text></g>
<g data-claude-anchor='latency'><text data-claude-text-id='takes' x='24' y='182' fontWeight='600' fill={ink}>How long a request takes, if it arrives then</text>
<path d={`M${X(0)} ${Y(5)}H${X(LAST)}M${X(0)} ${Y(10)}H${X(LAST)}M${X(0)} ${Y(15)}H${X(LAST)}`} stroke={grid}/><path d={`M${X(0)} ${Y(0) + 4}H${X(LAST)}`} stroke={edge} strokeWidth='1.25'/>
<g fontSize='12'><text data-claude-text-id='y15' x='68' y={Y(15) + 4} textAnchor='end' fill={quiet}>15 s</text><text data-claude-text-id='y10' x='68' y={Y(10) + 4} textAnchor='end' fill={quiet}>10 s</text><text data-claude-text-id='y5' x='68' y={Y(5) + 4} textAnchor='end' fill={quiet}>5 s</text><text data-claude-text-id='y0' x='68' y={Y(0) + 4} textAnchor='end' fill={quiet}>40 ms</text></g>
<path d={`M${X(0)} ${Y(EACH)}H${X(START)}L${X(END)} ${Y(peak)}L${X(END + drained(spike))} ${Y(EACH)}H${X(LAST)}`} fill='none' stroke={line} strokeWidth='2'/>
<path d={`M${X(0)} ${Y(EACH)}H${X(LAST)}`} fill='none' stroke={accent} strokeWidth='3'/>
{over && <text data-claude-text-id='everything' x={X(END) + 8} y={Y(peak) - 6} fill={ink}>accept everything</text>}{over && <text data-claude-text-id='sixteen' x={X(END) - 8} y={Y(0) - 10} textAnchor='end' fill={ink}>at most 16 at once</text>}{!over && <text data-claude-text-id='both' x={X(25)} y={Y(0) - 10} textAnchor='middle' fill={ink}>both ways the same</text>}</g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t0' x={X(0)} y='394' fill={quiet}>0 s</text><text data-claude-text-id='t10' x={X(10)} y='394' textAnchor='middle' fill={quiet}>10 s</text><text data-claude-text-id='t40' x={X(40)} y='394' textAnchor='middle' fill={quiet}>40 s</text><text data-claude-text-id='t70' x={X(70)} y='394' textAnchor='end' fill={quiet}>70 s</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{over ? `Accept everything: after 30 s, ${waiting(END, spike).toLocaleString('en-US')} wait, and the next takes ${peak.toFixed(1)} s` : 'Accept everything: nobody waits, and each takes 40 ms'}</div>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{over ? `At most 16 at once: 40 ms each, and ${spike - DONE} a second refused` : 'At most 16 at once: 40 ms each, and nobody refused'}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`The spike: ${spike} a second`}<input type='range' min='200' max='600' step='100' value={spike} onChange={e => setSpike(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{over && <span>{`When the spike ends, 100 a second still arrive, so the queue shrinks by 300 a second. It's gone ${drained(spike)} seconds later.`}</span>}
{spike === DONE && <span data-claude-text-id='say-edge'>As many arrive as the copy can finish. Here they come evenly spaced, so no queue forms; real traffic comes in clumps.</span>}
{spike < DONE && <span data-claude-text-id='say-under'>Fewer arrive than the copy can finish, so the spike makes nobody wait, and the limit refuses nobody.</span>}
</div>
</div>
</div>;
};
