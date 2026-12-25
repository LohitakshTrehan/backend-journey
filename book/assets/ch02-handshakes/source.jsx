const PLAN = { tcp: ['syn', 'synack', 'hello', 'server', 'get', 'ok'], quic: ['hello', 'server', 'get', 'ok'], open: ['get', 'ok'] };
const handshakes = order => (order.length - 2) / 2;
export default () => {
const [mode, setMode] = useState('tcp');
const [step, setStep] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const order = mode === 'tcp' ? PLAN.tcp : mode === 'quic' ? PLAN.quic : PLAN.open;
const now = step === 0 ? '' : order.at(step - 1);
const waits = handshakes(order);
const L = 236, R = 604, RT = 146, y0 = 134;
const seen = k => step === 0 || order.indexOf(k) < step ? 1 : 0.22;
const arrow = (k, y, right, main) => { const blue = now === k || (main && step === 0); return <path d={right ? `M${L} ${y}L${R - 2} ${y + 64}` : `M${R} ${y}L${L + 2} ${y + 64}`} fill='none' stroke={blue ? accent : line} strokeWidth={blue ? 2.5 : 1.5} markerEnd={blue ? 'url(#hs-arrow-on)' : 'url(#hs-arrow)'}/>; };
const trip = y => <rect x={L} y={y - 10} width={R - L} height={RT - 6} fill={tint}/>;
const span = y => <path d={`M212 ${y - 8}H204V${y + RT - 18}H212`} fill='none' stroke={edge} strokeWidth='1.25'/>;
const slide = { transition: 'transform 0.5s ease, opacity 0.3s ease' };
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = m => { setMode(m); setStep(0); };
const tlsY = mode === 'tcp' ? RT : 0;
const reqY = waits * RT;
return <div>
<svg viewBox='0 0 760 574' role='img' aria-label='Each handshake costs a round trip before the request can leave' fontSize='13'>
<defs>
<marker id='hs-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker>
<marker id='hs-arrow-on' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker>
</defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each handshake costs a round trip before the request can leave</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. A new connection needs a DNS lookup first, which isn't shown.</text>
<g data-claude-anchor='browser'><rect x={L - 70} y='70' width='140' height='34' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='browser' x={L} y='92' textAnchor='middle' fontWeight='600' fill={ink}>Browser</text></g>
<g data-claude-anchor='server'><rect x={R - 70} y='70' width='140' height='34' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='server' x={R} y='92' textAnchor='middle' fontWeight='600' fill={ink}>Server</text></g>
{mode === 'tcp' && <g data-claude-anchor='trip-tcp'>
{trip(y0)}{span(y0)}
<text data-claude-text-id='tcp-name' x='24' y={y0 + 56} fontWeight='600' fill={ink}>TCP handshake</text>
<text data-claude-text-id='tcp-cost' x='24' y={y0 + 74} fill={quiet}>1 round trip</text>
<g style={slide} opacity={seen('syn')}>{arrow('syn', y0, true)}<text data-claude-text-id='syn' x={R - 14} y={y0 + 18} textAnchor='end' fontWeight='600' fill={ink}>SYN</text></g>
<g style={slide} opacity={seen('synack')}>{arrow('synack', y0 + 66, false)}<text data-claude-text-id='synack' x={L + 14} y={y0 + 86} fontWeight='600' fill={ink}>SYN-ACK</text></g>
</g>}
{mode !== 'open' && <g data-claude-anchor='trip-tls' style={{ ...slide, transform: `translateY(${tlsY}px)` }}>
{trip(y0)}{span(y0)}
{mode === 'tcp' && <text data-claude-text-id='tls-name' x='24' y={y0 + 56} fontWeight='600' fill={ink}>TLS 1.3 handshake</text>}
{mode === 'quic' && <text data-claude-text-id='quic-name' x='24' y={y0 + 56} fontWeight='600' fill={ink}>QUIC, with TLS in it</text>}
<text data-claude-text-id='tls-cost' x='24' y={y0 + 74} fill={quiet}>1 round trip</text>
<g style={slide} opacity={seen('hello')}>{arrow('hello', y0, true)}
{mode === 'tcp' && <text data-claude-text-id='hello' x={R - 14} y={y0 + 6} textAnchor='end' fontWeight='600' fill={ink}>ACK, ClientHello</text>}
{mode === 'quic' && <text data-claude-text-id='hello-quic' x={R - 14} y={y0 + 6} textAnchor='end' fontWeight='600' fill={ink}>ClientHello</text>}
<text data-claude-text-id='hello-has' x={R - 14} y={y0 + 22} textAnchor='end' fontSize='12' fill={quiet}>the site's name, a public value</text></g>
<g style={slide} opacity={seen('server')}>{arrow('server', y0 + 66, false)}<text data-claude-text-id='serverhello' x={L + 14} y={y0 + 72} fontWeight='600' fill={ink}>ServerHello, certificate</text>
<text data-claude-text-id='server-has' x={L + 14} y={y0 + 88} fontSize='12' fill={quiet}>a public value, then all encrypted</text></g>
</g>}
<g data-claude-anchor='trip-request' style={{ ...slide, transform: `translateY(${reqY}px)` }}>
{span(y0)}
<text data-claude-text-id='req-name' x='24' y={y0 + 56} fontWeight='600' fill={ink}>Your request</text>
<text data-claude-text-id='req-cost' x='24' y={y0 + 74} fill={quiet}>1 round trip</text>
<g style={slide} opacity={seen('get')}>{arrow('get', y0, true, true)}
{mode !== 'open' && <text data-claude-text-id='get' x={R - 14} y={y0 + 18} textAnchor='end' fontWeight='600' fill={ink}>Finished, GET /</text>}
{mode === 'open' && <text data-claude-text-id='get-open' x={R - 14} y={y0 + 18} textAnchor='end' fontWeight='600' fill={ink}>GET /</text>}</g>
<g style={slide} opacity={seen('ok')}>{arrow('ok', y0 + 66, false)}<text data-claude-text-id='ok' x={L + 14} y={y0 + 86} fontWeight='600' fill={ink}>200 OK, first bytes</text></g>
</g>
<g data-claude-anchor='lifelines' stroke={edge} strokeWidth='1.25'><line x1={L} x2={L} y1='104' y2={y0 + 3 * RT - 8}/><line x1={R} x2={R} y1='104' y2={y0 + 3 * RT - 8}/></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${waits} round trip${waits === 1 ? '' : 's'} before the request leaves`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === order.length ? 0.45 : 1 }} disabled={step === order.length} onClick={() => setStep(s => Math.min(order.length, s + 1))}>Next</button>
<span style={{ marginLeft: 12, fontSize: 13 }}>Connection:</span>
<button type='button' aria-pressed={mode === 'tcp'} style={btn(mode === 'tcp')} onClick={() => pick('tcp')}>New, HTTP/1.1 or 2</button>
<button type='button' aria-pressed={mode === 'quic'} style={btn(mode === 'quic')} onClick={() => pick('quic')}>New, HTTP/3</button>
<button type='button' aria-pressed={mode === 'open'} style={btn(mode === 'open')} onClick={() => pick('open')}>Already open</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 0 && mode === 'tcp' && <span data-claude-text-id='say-all-tcp'>Shaded: the handshakes, paid once per connection. Press Next to follow each message.</span>}
{step === 0 && mode === 'quic' && <span data-claude-text-id='say-all-quic'>QUIC and TLS share one handshake, which saves a round trip. Press Next to follow each message.</span>}
{step === 0 && mode === 'open' && <span data-claude-text-id='say-all-open'>The connection is open and both sides have the key, so the request leaves at once.</span>}
{now === 'syn' && <span data-claude-text-id='say-syn'>SYN: the browser asks to open a connection, and says which number its bytes will count from.</span>}
{now === 'synack' && <span data-claude-text-id='say-synack'>SYN-ACK: the server agrees and gives its own starting number. One round trip is spent, and none of your data has moved.</span>}
{now === 'hello' && mode === 'tcp' && <span data-claude-text-id='say-hello'>ACK ends TCP's handshake, and the browser's first TLS message follows it at once. ClientHello names the site it wants (SNI) and carries the browser's public value for the key.</span>}
{now === 'hello' && mode === 'quic' && <span data-claude-text-id='say-hello-quic'>ClientHello is the very first message: it names the site (SNI) and carries the browser's public value for the key. There's no TCP handshake to wait for first.</span>}
{now === 'server' && <span data-claude-text-id='say-server'>ServerHello carries the server's public value, so both sides can now make the same key. The rest of its reply is encrypted: the certificate, and a signature made with the server's private key.</span>}
{now === 'get' && mode !== 'open' && <span data-claude-text-id='say-get'>The browser checks the certificate and the signature, then sends Finished, which ends the TLS handshake, and your request right behind it.</span>}
{now === 'get' && mode === 'open' && <span data-claude-text-id='say-get-open'>No handshake: the request is the first thing sent.</span>}
{now === 'ok' && <span data-claude-text-id='say-ok'>The first bytes of the response arrive one round trip after the request left, plus the time the server needs.</span>}
</div>
</div>
</div>;
};
