export default () => {
const [mode, setMode] = useState('good');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const x0 = 196, xT = 292, xR = 436, x8 = 600, xK = 690;
const none = mode === 'none', stuck = mode === 'stuck';
const reqEnd = none ? xT : stuck ? x8 : xR, procEnd = none ? xT : stuck ? x8 : xR + 26;
const bar = (y, x2, hot) => <rect x={x0} y={y} width={x2 - x0} height='22' rx='6' fill={hot ? accent : tint} fillOpacity={hot ? 0.16 : 1} stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/>;
const cross = (x, y) => <path d={`M${x - 6} ${y - 6}l12 12M${x + 6} ${y - 6}l-12 12`} fill='none' stroke={bad} strokeWidth='2.5'/>;
const tick = x => <line x1={x} x2={x} y1='91' y2='99' stroke={edge} strokeWidth='1.25'/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 328' role='img' aria-label='The same signal at the same moment: a handler decides who notices' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The same signal at the same moment: a handler decides who notices</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One instance being stopped, 200 ms into a request.</text>
<g data-claude-anchor='time-axis'>{tick(x0)}{tick(xR)}{tick(x8)}<line x1={xT} x2={xT} y1='92' y2='318' stroke={ink} strokeWidth='2'/>
<text data-claude-text-id='t0' x={x0} y='84' textAnchor='middle' fontSize='12' fill={quiet}>0</text><text data-claude-text-id='t200' x={xT} y='84' textAnchor='middle' fontWeight='600' fill={ink}>SIGTERM, 200 ms</text><text data-claude-text-id='t500' x={xR} y='84' textAnchor='middle' fontSize='12' fill={quiet}>500 ms</text>
<text data-claude-text-id='t8' x={x8} y='84' textAnchor='middle' fontSize='12' fill={quiet}>8 s later</text><text data-claude-text-id='t10' x={xK} y='84' textAnchor='middle' fontSize='12' fill={quiet}>10 s later</text><text data-claude-text-id='kill' x='736' y='101' textAnchor='end' fontSize='12' fill={quiet}>SIGKILL, if needed</text>
<path d='M508 78l-5 12M516 78l-5 12' fill='none' stroke={quiet} strokeWidth='1.5'/></g>
<g data-claude-anchor='lane-request'><text data-claude-text-id='l-req' x='24' y='122' fontWeight='600' fill={ink}>The request</text>{bar(106, reqEnd, true)}
{mode === 'good' && <text data-claude-text-id='req-good' x={xR + 12} y='122' fill={ink}>answered</text>}
{mode !== 'good' && cross(reqEnd, 117)}
{none && <text data-claude-text-id='req-none' x={xT + 14} y='122' fontWeight='600' fill={ink}>cut off: a network error</text>}
{stuck && <text data-claude-text-id='req-stuck' x={x8 - 14} y='145' textAnchor='end' fontWeight='600' fill={ink}>never finishes, so it's cut off</text>}</g>
<g data-claude-anchor='lane-idle'><text data-claude-text-id='l-idle' x='24' y='168' fontWeight='600' fill={ink}>An idle connection</text>{bar(152, xT, false)}
{!none && <text data-claude-text-id='idle-closed' x={xT + 14} y='168' fill={ink}>closed</text>}{none && <text data-claude-text-id='idle-cut' x={xT + 14} y='168' fill={ink}>cut off</text>}</g>
<g data-claude-anchor='lane-new'><text data-claude-text-id='l-new' x='24' y='214' fontWeight='600' fill={ink}>A new connection</text>{cross(xT + 40, 209)}<text data-claude-text-id='new-refused' x={xT + 56} y='214' fill={ink}>refused</text></g>
<g data-claude-anchor='lane-pool'><text data-claude-text-id='l-pool' x='24' y='260' fontWeight='600' fill={ink}>The database pool</text>{bar(244, none ? xT : stuck ? x8 : xR + 8, false)}
{mode === 'good' && <text data-claude-text-id='pool-good' x={xR + 20} y='260' fill={ink}>closed, after the request</text>}{none && <text data-claude-text-id='pool-none' x={xT + 14} y='260' fill={ink}>cut off</text>}</g>
<g data-claude-anchor='lane-process'><text data-claude-text-id='l-proc' x='24' y='306' fontWeight='600' fill={ink}>The process</text>{bar(290, procEnd, false)}
{mode === 'good' && <text data-claude-text-id='proc-good' x={procEnd + 12} y='306' fontWeight='600' fill={ink}>exits with 0</text>}
{none && <text data-claude-text-id='proc-none' x={xT + 14} y='306' fontWeight='600' fill={ink}>ends at once</text>}
{stuck && <text data-claude-text-id='proc-stuck' x={x8 - 12} y='306' textAnchor='end' fontWeight='600' fill={ink}>its own time limit, 8 s: exits with 1</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={none} style={btn(none)} onClick={() => setMode('none')}>No handler</button>
<button type='button' aria-pressed={mode === 'good'} style={btn(mode === 'good')} onClick={() => setMode('good')}>Graceful shutdown</button>
<button type='button' aria-pressed={stuck} style={btn(stuck)} onClick={() => setMode('stuck')}>Graceful, but a request hangs</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{none && <span data-claude-text-id='say-none'>The signal ends the process where it stands. The user waiting for that request sees it fail.</span>}
{mode === 'good' && <span data-claude-text-id='say-good'>The server takes no new connections, finishes the request it has, then closes the pool and exits. The user never knows.</span>}
{stuck && <span data-claude-text-id='say-stuck'>The server would wait for this request forever, so it sets a limit of its own, shorter than the platform's 10 seconds. That leaves it time to log what happened before it exits.</span>}
</div>
</div>
</div>;
};
