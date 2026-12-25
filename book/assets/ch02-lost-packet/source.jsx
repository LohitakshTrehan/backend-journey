const PACKETS = [{ n: 1, file: 'a' }, { n: 2, file: 'b' }, { n: 3, file: 'c' }, { n: 4, file: 'a' }, { n: 5, file: 'b' }, { n: 6, file: 'c' }];
const arrivals = lost => [...PACKETS.filter(p => p.n !== lost).map(p => p.n), lost];
const handedOver = (here, shared) => PACKETS.filter(p => here.includes(p.n) && PACKETS.every(q => q.n >= p.n || here.includes(q.n) || (!shared && q.file !== p.file))).map(p => p.n);
export default () => {
const [lost, setLost] = useState(2);
const [t, setT] = useState(5);
const [on, setOn] = useState(false);
const [ran, setRan] = useState(false);
useEffect(() => { if (!on) return; const id = setInterval(() => setT(v => Math.min(6, v + 1)), 1100); return () => clearInterval(id); }, [on]);
useEffect(() => { if (t >= 6) setOn(false); }, [t]);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', bad = 'var(--cds-chart-status-critical)';
const order = arrivals(lost), here = order.slice(0, t);
const viaTcp = handedOver(here, true), viaQuic = handedOver(here, false);
const X = n => 172 + (n - 1) * 96;
const move = { transition: 'transform 0.6s ease' };
const name = f => f === 'a' ? 'A' : f === 'b' ? 'B' : 'C';
const lane = (y0, given, key) => PACKETS.map(p => { const inn = here.includes(p.n), up = given.includes(p.n); return <g key={`${key}${p.n}`} style={{ ...move, transform: `translate(${X(p.n)}px, ${up ? y0 + 60 : y0}px)` }}>
<rect x='0' y='0' width='68' height='40' rx='8' fill={up ? accent : inn ? tint : 'none'} fillOpacity={up ? 0.16 : 1} stroke={up ? accent : p.n === lost && !inn ? bad : edge} strokeWidth={up ? 2 : 1.25} strokeDasharray={inn ? 'none' : '4 4'}/>
<text x='34' y={p.n === lost && !inn ? 18 : 25} textAnchor='middle' fontWeight='600' fill={inn ? ink : quiet}>{`${p.n} · ${name(p.file)}`}</text>
{p.n === lost && !inn && <text x='34' y='33' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>lost</text>}</g>; });
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = n => { setOn(false); setRan(false); setLost(n); setT(5); };
return <div>
<svg viewBox='0 0 760 398' role='img' aria-label='HTTP/2 holds everything behind a lost packet; HTTP/3 holds only that file' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>HTTP/2 holds everything behind a lost packet; HTTP/3 holds only that file</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each packet carries a piece of file A, B or C. Dashed: not here yet. Grey: arrived, but waiting.</text>
<g data-claude-anchor='lane-http2'>
<text data-claude-text-id='h2-name' x='24' y='84' fontSize='14' fontWeight='600' fill={ink}>HTTP/2: TCP keeps one order for all the files</text>
<text data-claude-text-id='h2-arrived' x='24' y='123' fill={quiet}>not handed over</text>
<text data-claude-text-id='h2-given' x='24' y='183' fill={quiet}>handed over</text>
<line x1='24' x2='736' y1='148' y2='148' stroke={edge} strokeWidth='1.25'/>
{lane(98, viaTcp, 'h')}
</g>
<g data-claude-anchor='lane-http3'>
<text data-claude-text-id='h3-name' x='24' y='260' fontSize='14' fontWeight='600' fill={ink}>HTTP/3: QUIC keeps an order for each file</text>
<text data-claude-text-id='h3-arrived' x='24' y='299' fill={quiet}>not handed over</text>
<text data-claude-text-id='h3-given' x='24' y='359' fill={quiet}>handed over</text>
<line x1='24' x2='736' y1='324' y2='324' stroke={edge} strokeWidth='1.25'/>
{lane(274, viaQuic, 'q')}
</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 13 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{t === 6 ? 'About a round trip later, the resend arrives, and both have handed over everything.' : `${t} of 6 packets arrived. Handed over: ${viaTcp.length} by HTTP/2, ${viaQuic.length} by HTTP/3.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
<button type='button' style={btn(false)} onClick={() => { if (!on && (t >= 6 || !ran)) setT(0); setRan(true); setOn(v => !v); }}>{on ? 'Pause' : 'Play'}</button>
<button type='button' style={{ ...btn(false), opacity: t === 0 ? 0.45 : 1 }} disabled={t === 0} onClick={() => { setOn(false); setRan(true); setT(v => Math.max(0, v - 1)); }}>Back</button>
<button type='button' style={{ ...btn(false), opacity: t === 6 ? 0.45 : 1 }} disabled={t === 6} onClick={() => { setOn(false); setRan(true); setT(v => Math.min(6, v + 1)); }}>Next</button>
<span style={{ marginLeft: 12 }}>Lose packet:</span>
{PACKETS.slice(0, 5).map(p => <button key={p.n} type='button' aria-pressed={lost === p.n} style={btn(lost === p.n)} onClick={() => pick(p.n)}>{p.n}</button>)}
</div>
</div>
</div>;
};
