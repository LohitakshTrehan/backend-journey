const at = (h, m) => h * 60 + m;
const clock = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const expiry = t => Math.ceil((t + 60) / 60) * 60;
const ASKS = [{ t: at(10, 20), who: 'you' }, { t: at(10, 50), who: 'you' }, { t: at(11, 10), who: 'you' }, { t: at(12, 30), who: 'friend', signed: at(10, 20) }, { t: at(12, 31), who: 'friend', signed: at(10, 20), says: at(13, 0) }];
const run = asks => { const browser = [], edge = []; return asks.map(a => { const signed = expiry(a.signed || a.t), exp = a.says || signed, own = browser.filter(c => c.who === a.who && a.t - c.t < 60), kept = edge.length > 0; const before = { own: own.map(c => c.exp), kept }; const end = own.some(c => c.exp === exp) ? 'browser' : exp !== signed ? 'forged' : a.t > exp ? 'expired' : kept ? 'edge' : 'origin'; if (end === 'origin') edge.push(a.t); if (end === 'edge' || end === 'origin') browser.push({ who: a.who, exp, t: a.t }); return { ...a, exp, end, ...before }; }); };
const path = end => end === 'browser' ? ['its own copy'] : end === 'forged' ? ['no copy', '403: no match'] : end === 'expired' ? ['no copy', '410: too late'] : end === 'edge' ? ['no copy', 'valid', 'HIT'] : ['no copy', 'valid', 'MISS', 'asked'];
const result = r => `${clock(r.t)}: ${r.end === 'browser' ? 'the browser\'s own copy, and no request' : r.end === 'edge' ? 'the edge\'s copy, and the origin isn\'t asked' : r.end === 'origin' ? 'neither cache has a copy, so the origin is asked' : r.end === 'expired' ? 'refused, though the edge holds a copy' : 'refused, because the edit broke the signature'}`;
export default () => {
const [pick, setPick] = useState(2);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const rows = run(ASKS), now = rows.at(pick), X = i => 184 + i * 140;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', margin: on ? 0 : 1, background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 400' role='img' aria-label='A new signature still finds the old copy' fontSize='13'>
<defs><marker id='signed-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A new signature still finds the old copy</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One thumbnail. The browser's cache is keyed by the whole URL, the edge's by the path.</text>
<g data-claude-anchor='stops'>{[0, 1, 2, 3].map(i => <rect key={i} x={X(i)} y='68' width='124' height='50' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>)}
<text x={X(0) + 62} y='88' textAnchor='middle' fontWeight='600' fill={ink}>{now.who === 'you' ? 'Your browser' : 'Friend\'s browser'}</text><text data-claude-text-id='stop-check' x={X(1) + 62} y='88' textAnchor='middle' fontWeight='600' fill={ink}>Edge: check</text><text data-claude-text-id='stop-edge' x={X(2) + 62} y='88' textAnchor='middle' fontWeight='600' fill={ink}>Edge: cache</text><text data-claude-text-id='stop-origin' x={X(3) + 62} y='88' textAnchor='middle' fontWeight='600' fill={ink}>Origin</text>
<text data-claude-text-id='holds' x='36' y='88' fontSize='12' fill={quiet}>What each one</text><text x='36' y='107' fontSize='12' fill={quiet}>{`holds at ${clock(now.t)}:`}</text>
<text x={X(0) + 62} y='107' textAnchor='middle' fontSize='12' fill={ink}>{now.own.length === 0 ? 'nothing' : `a copy (${clock(now.own.at(0))} URL)`}</text><text data-claude-text-id='secret' x={X(1) + 62} y='107' textAnchor='middle' fontSize='12' fill={quiet}>the secret</text><text x={X(2) + 62} y='107' textAnchor='middle' fontSize='12' fill={ink}>{now.kept ? 'the thumbnail' : 'nothing'}</text><text data-claude-text-id='object' x={X(3) + 62} y='107' textAnchor='middle' fontSize='12' fill={quiet}>the thumbnail</text></g>
<g data-claude-anchor='requests'>{rows.map((r, i) => { const y = 132 + i * 50, on = i === pick, stops = path(r.end), refused = r.end === 'expired' || r.end === 'forged'; return <g key={r.t}>
{on && <rect x='24' y={y} width='712' height='44' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>}
<text x='36' y={y + 19} fontWeight='600' fill={ink}>{`${clock(r.t)}, ${r.who === 'you' ? 'you' : 'a friend'}`}</text><text x='36' y={y + 35} fontSize='12' fill={quiet}>{r.says ? `URL edited to ${clock(r.exp)}` : `URL until ${clock(r.exp)}`}</text>
{stops.map((s, j) => { const last = j === stops.length - 1; return <g key={j}><path d={`M${j === 0 ? 156 : X(j) - 15} ${y + 22}H${X(j) - 1}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#signed-arrow)'/><rect x={X(j)} y={y + 9} width='124' height='26' rx='8' fill={page}/><rect x={X(j)} y={y + 9} width='124' height='26' rx='8' fill={last ? refused ? bad : tint : page} fillOpacity={last && refused ? 0.14 : 1} stroke={last && refused ? bad : last ? ink : edge} strokeWidth={last && refused ? 2 : 1.25}/><text x={X(j) + 62} y={y + 26} textAnchor='middle' fontWeight={last ? 600 : 400} fill={last ? ink : quiet}>{s}</text></g>; })}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(now)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13 }}>
<span data-claude-text-id='request-at'>The request at</span>
{rows.map((r, i) => <button key={r.t} type='button' aria-pressed={i === pick} style={btn(i === pick)} onClick={() => setPick(i)}>{clock(r.t)}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{pick === 0 && <span data-claude-text-id='say-1'>The app signs until the first whole hour at least an hour away: 12:00. The edge finds the signature valid, asks the origin, and keeps the thumbnail for 7 days.</span>}
{pick === 1 && <span data-claude-text-id='say-2'>An hour from 10:50 also rounds up to 12:00, so the app gives the same URL, letter for letter. The browser may reuse the 10:20 copy until 11:20.</span>}
{pick === 2 && <span data-claude-text-id='say-3'>Now the app signs until 13:00. The URL is new, so the browser has no copy under it. The path is the same, so the edge does.</span>}
{pick === 3 && <span data-claude-text-id='say-4'>A friend opens the first link, which ran out at 12:00. The edge checks before it looks in its cache, so the copy it holds doesn't help.</span>}
{pick === 4 && <span data-claude-text-id='say-5'>The friend edits the link to say 13:00. The signature covers the expiry too, so it no longer matches, and signing a new one takes the secret.</span>}
</div>
</div>
</div>;
};
