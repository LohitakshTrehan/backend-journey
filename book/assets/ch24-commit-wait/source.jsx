const errOf = age => 90 + 15 * age, epsOf = age => 100 + 20 * age;
const run = (age, wait) => { const e = errOf(age), w = epsOf(age), s1 = e + w, ack = wait ? 2 * w + 10 : 0, t2 = ack + 100, s2 = t2 - e + w; return { e, w, s1, ack, t2, s2, lo1: e - w, lo2: t2 - e - w, ok: s2 > s1 }; };
const ms = h => (h / 100).toFixed(2);
const one = h => (h / 100).toFixed(1);
export default () => {
const [wait, setWait] = useState(true);
const [age, setAge] = useState(25);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const r = run(age, wait), X = h => 24 + (h / 100 + 12) * 20.9;
const bar = (lo, hi, at, y) => <g><rect x={X(lo)} y={y} width={X(hi) - X(lo)} height='20' rx='4' fill={tint} stroke={edge} strokeWidth='1.25'/><circle cx={X(at)} cy={y + 10} r='5' fill={ink}/></g>;
const tick = h => <path d={`M${X(h)} 286v8`} fill='none' stroke={edge} strokeWidth='1.25'/>;
const btn = hot => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: hot ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', margin: hot ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='Commit wait makes a later transaction get a larger timestamp' fontSize='13'>
<defs><marker id='cw-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Commit wait makes a later transaction get a larger timestamp</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A bar is TT.now() at a commit, its dot the true time, and its right end the timestamp. Times are in ms.</text>
<g data-claude-anchor='fast'><text data-claude-text-id='fast' x='24' y='88' fontWeight='600' fill={ink}>T1, on the fast clock</text><text x='180' y='88' fill={quiet}>{`${ms(r.e)} ms ahead, and ε is ${ms(r.w)}`}</text>{bar(r.lo1, r.s1, 0, 104)}<text x={X(r.s1) + 8} y='118' fontWeight='600' fill={ink}>{`s1 = ${ms(r.s1)}`}</text></g>
<g data-claude-anchor='s1'><path d={`M${X(r.s1)} 124V228`} fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='4 4'/></g>
{wait && <g data-claude-anchor='commit-wait'><rect x={X(0)} y='136' width={X(r.ack) - X(0)} height='22' rx='4' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/><text data-claude-text-id='wait' x={X(0) - 10} y='152' textAnchor='end' fill={ink}>commit wait</text><text x={X(r.ack) + 12} y='152' fontSize='12' fill={ink}>{`client told at ${one(r.ack)} ms`}</text><text data-claude-text-id='handoff' x={X(r.t2) + 8} y='186' fontSize='12' fill={ink}>T2 starts 1 ms later</text></g>}
{!wait && <g data-claude-anchor='no-wait'><text data-claude-text-id='no-wait' x={X(0) - 12} y='152' textAnchor='end' fill={ink}>no wait: client told at once</text><text data-claude-text-id='handoff-now' x={X(0) - 4} y='186' textAnchor='end' fontSize='12' fill={ink}>T2 starts 1 ms later</text></g>}
<g data-claude-anchor='handoff'><circle cx={X(r.ack)} cy='147' r='4.5' fill={line}/><path d={`M${X(r.ack) + 2} 152L${X(r.t2)} 204`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#cw-arrow)'/></g>
<g data-claude-anchor='slow'>{bar(r.lo2, r.s2, r.t2, 206)}{!r.ok && <path d={`M${X(r.s2)} 201V231`} fill='none' stroke={bad} strokeWidth='2.5'/>}<text x={X(r.s2)} y='246' textAnchor='middle' fontWeight='600' fill={ink}>{`s2 = ${ms(r.s2)}${r.ok ? '' : ', too early'}`}</text><text data-claude-text-id='slow' x='24' y='268' fontWeight='600' fill={ink}>T2, on the slow clock</text><text x='184' y='268' fill={quiet}>{`${ms(r.e)} ms behind`}</text></g>
<g data-claude-anchor='axis' fontSize='12'><path d='M24 290H736' fill='none' stroke={edge} strokeWidth='1.25'/>{tick(-1000)}{tick(0)}{tick(1000)}{tick(2000)}<text data-claude-text-id='t-10' x={X(-1000)} y='308' textAnchor='middle' fill={quiet}>-10</text><text data-claude-text-id='t-0' x={X(0)} y='308' textAnchor='middle' fill={quiet}>0</text><text data-claude-text-id='t-axis' x={X(500)} y='308' textAnchor='middle' fill={quiet}>true time</text><text data-claude-text-id='t-1' x={X(1000)} y='308' textAnchor='middle' fill={quiet}>10</text><text data-claude-text-id='t-2' x={X(2000)} y='308' textAnchor='middle' fill={quiet}>20</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{r.ok ? `s1 = ${ms(r.s1)}, s2 = ${ms(r.s2)}: the right order. T1 waited ${one(r.ack)} ms` : `s1 = ${ms(r.s1)}, s2 = ${ms(r.s2)}: T2 came later and is stamped earlier`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={wait} style={btn(wait)} onClick={() => setWait(true)}>Wait</button>
<button type='button' aria-pressed={!wait} style={btn(!wait)} onClick={() => setWait(false)}>Don't wait</button>
<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6, marginLeft: 8, whiteSpace: 'nowrap' }}>{`Seconds since the last sync: ${age}`}<input type='range' min='0' max='30' step='1' value={age} onChange={e => setAge(Number(e.target.value))} style={{ width: 200 }}/></label>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{wait && <span data-claude-text-id='say-wait'>T1's client hears of the commit only once s1 has surely passed, so whatever starts after that gets a later timestamp.</span>}
{!wait && <span data-claude-text-id='say-now'>T1's clock runs ahead and T2's runs behind, so even T2's latest is below s1. A read as of a time between s2 and s1 would show T2's writes without T1's.</span>}
</div>
</div>
</div>;
};
