const LIMIT = 10, SECOND = 1000, GAP = 100;
const times = burst => [...Array.from({ length: burst }, () => 0), ...Array.from({ length: 19 }, (_, k) => (k + 1) * GAP)];
const bucket = burst => times(burst).reduce((s, t) => { const level = Math.min(LIMIT * GAP, s.level + t - s.at), pass = level >= GAP; return { level: pass ? level - GAP : level, at: t, sent: [...s.sent, { t, pass }] }; }, { level: LIMIT * GAP, at: 0, sent: [] }).sent;
const log = burst => times(burst).reduce((s, t) => { const kept = s.kept.filter(x => x > t - SECOND), pass = kept.length < LIMIT; return { kept: pass ? [...kept, t] : kept, sent: [...s.sent, { t, pass }] }; }, { kept: [], sent: [] }).sent;
const inBand = sent => sent.filter(r => r.pass && r.t < SECOND).length;
export default () => {
const [burst, setBurst] = useState(10);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = t => 252 + t * 0.24, sentB = bucket(burst), sentL = log(burst), passB = inBand(sentB), passL = inBand(sentL);
const dots = (sent, y) => sent.map((r, i) => { const x = X(r.t), cy = y - 8 - (r.t === 0 ? i * 10 : 0); return r.pass ? <circle key={i} cx={x} cy={cy} r='4' fill={accent}/> : <circle key={i} cx={x} cy={cy} r='3.3' fill='none' stroke={bad} strokeWidth='1.6'/>; });
const line = y => <path d={`M${X(0)} ${y}H732`} stroke={edge} strokeWidth='1.25'/>;
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='Both limit to 10 a second, but the bucket lets a burst in on top' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Both limit to 10 a second, but the bucket lets a burst in on top</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue requests passed, hollow red ones were refused. The grey band is one second wide.</text>
<rect x={X(-50)} y='92' width='240' height='220' fill={tint}/>
<text x={X(0) - 4} y='84' fontSize='12' fill={ink}>{burst > 1 ? 'a burst, then one request every 100 ms' : 'one request every 100 ms'}</text>
<g data-claude-anchor='bucket'><text data-claude-text-id='bucket-name' x='24' y='140' fontWeight='600' fill={ink}>Token bucket</text><text data-claude-text-id='bucket-note' x='24' y='158' fontSize='12' fill={quiet}>holds 10, gains 10 a second</text><text x='24' y='182' fill={ink}>{`${passB} passed in the band`}</text>{line(200)}{dots(sentB, 200)}</g>
<g data-claude-anchor='log'><text data-claude-text-id='log-name' x='24' y='252' fontWeight='600' fill={ink}>Sliding log</text><text data-claude-text-id='log-note' x='24' y='270' fontSize='12' fill={quiet}>10 in the last second</text><text x='24' y='294' fill={ink}>{`${passL} passed in the band`}</text>{line(312)}{dots(sentL, 312)}</g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t0' x={X(0)} y='332' textAnchor='middle' fill={quiet}>0 s</text><text data-claude-text-id='t05' x={X(500)} y='332' textAnchor='middle' fill={quiet}>0.5 s</text><text data-claude-text-id='t1' x={X(1000)} y='332' textAnchor='middle' fill={quiet}>1 s</text><text data-claude-text-id='t15' x={X(1500)} y='332' textAnchor='middle' fill={quiet}>1.5 s</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`In that second, the bucket let ${passB} through and the log ${passL}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`The burst: ${burst} at once`}<input type='range' min='0' max='10' step='1' value={burst} onChange={e => setBurst(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{burst > 1 && <span data-claude-text-id='say-burst'>The bucket starts full, so the burst passes, and a token is back in time for each later request. The log counts the burst, so once 10 have passed it refuses until the burst is a second old.</span>}
{burst < 2 && <span data-claude-text-id='say-steady'>There's no burst to let in, and a request every 100 ms is 10 a second. Neither one refuses anything.</span>}
</div>
</div>
</div>;
};
