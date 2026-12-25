const pub = secret => 5 ** secret % 23;
// Chosen so that no pair puts a secret or the key on the wire by chance: 5 ** 2 % 23 is 2, for one.
const SECRETS = [5, 6, 7, 10];
const shared = (other, secret) => other ** secret % 23;
export default () => {
const [step, setStep] = useState(3);
const [a, setA] = useState(6);
const [b, setB] = useState(7);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const A = pub(a), B = pub(b), key = shared(B, a), other = shared(A, b);
const dim = n => ({ opacity: step >= n ? 1 : 0.25, transition: 'opacity 0.3s ease' });
const L = 24, R = 520, W = 216, wx = 272, ww = 216;
const cell = (x, y, hot) => <rect x={x} y={y} width={W} height='38' rx='8' fill={hot ? accent : 'none'} fillOpacity='0.14' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/>;
const chip = (x, y, w) => <rect x={x} y={y} width={w} height='30' rx='6' fill={page} stroke={edge} strokeWidth='1.25'/>;
const num = (x, y, v) => <text x={x} y={y} textAnchor='end' fontSize='15' fontWeight='600' fill={ink}>{v}</text>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='Both sides end with the same key, and the wire never carries it' fontSize='13'>
<defs><marker id='dh-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Both sides end with the same key, and the wire never carries it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Diffie-Hellman with toy numbers. The formulas are JavaScript: % is the remainder of a division.</text>
<g data-claude-anchor='columns'><rect x={wx} y='70' width={ww} height='284' rx='10' fill={tint}/>
<text data-claude-text-id='client' x={L} y='92' fontWeight='600' fill={ink}>The client</text><text data-claude-text-id='wire' x='380' y='92' textAnchor='middle' fontWeight='600' fill={ink}>What the wire shows</text><text data-claude-text-id='server' x={R} y='92' fontWeight='600' fill={ink}>The server</text></g>
<g data-claude-anchor='secrets' style={dim(1)}>{cell(L, 104, false)}{cell(R, 104, false)}<text data-claude-text-id='c-secret' x={L + 12} y='128' fontSize='12' fill={quiet}>its secret</text>{num(L + W - 14, 129, a)}<text data-claude-text-id='s-secret' x={R + 12} y='128' fontSize='12' fill={quiet}>its secret</text>{num(R + W - 14, 129, b)}
<text data-claude-text-id='w-1' x='380' y='128' textAnchor='middle' fontSize='12' fill={quiet}>nothing yet</text></g>
<g data-claude-anchor='public-values' style={dim(2)}>{cell(L, 154, false)}{cell(R, 154, false)}<text x={L + 12} y='178' fontSize='12' style={mono} fill={ink}>{`5 ** ${a} % 23`}</text>{num(L + W - 14, 179, A)}<text x={R + 12} y='178' fontSize='12' style={mono} fill={ink}>{`5 ** ${b} % 23`}</text>{num(R + W - 14, 179, B)}
{chip(300, 158, 52)}{chip(408, 158, 52)}<text x='326' y='178' textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>{A}</text><text x='434' y='178' textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>{B}</text>
<path d='M240 173H298M520 173H462' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#dh-arrow)'/><path d='M240 173H298' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#dh-arrow)'/></g>
<g data-claude-anchor='the-key' style={dim(3)}>{cell(L, 204, true)}{cell(R, 204, true)}<text x={L + 12} y='228' fontSize='12' style={mono} fill={ink}>{`${B} ** ${a} % 23`}</text>{num(L + W - 14, 229, key)}<text x={R + 12} y='228' fontSize='12' style={mono} fill={ink}>{`${A} ** ${b} % 23`}</text>{num(R + W - 14, 229, other)}
<text data-claude-text-id='w-3' x='380' y='228' textAnchor='middle' fontSize='12' fill={quiet}>the key isn't sent</text></g>
<g data-claude-anchor='certificate' style={dim(4)}>{cell(L, 254, false)}{cell(R, 254, false)}{chip(300, 258, 160)}<path d='M520 273H462' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#dh-arrow)'/><path d='M300 273H242' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#dh-arrow)'/>
<text data-claude-text-id='s-cert' x={R + 12} y='278' fontSize='12' fill={ink}>its certificate and a signature</text><text data-claude-text-id='w-4' x='380' y='277' textAnchor='middle' fontSize='12' fill={ink}>locked with the key</text><text data-claude-text-id='c-open' x={L + 12} y='278' fontSize='12' fill={ink}>unlocks them with the key</text></g>
<g data-claude-anchor='check' style={dim(5)}>{cell(L, 304, false)}<text data-claude-text-id='c-check' x={L + 12} y='328' fontSize='12' fill={ink}>checks both: it's the server</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step < 3 ? 'No key yet' : `The client's key: ${key}. The server's key: ${other}.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 20px', alignItems: 'center', fontSize: 13 }}>
<span style={{ display: 'flex', gap: 8 }}><button type='button' style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} disabled={step === 1} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === 5 ? 0.45 : 1 }} disabled={step === 5} onClick={() => setStep(s => Math.min(5, s + 1))}>Next</button></span>
<label style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>{`Client's secret: ${a}`}<input type='range' min='0' max='3' step='1' aria-valuetext={`${a}`} value={SECRETS.indexOf(a)} onChange={e => setA(SECRETS.at(Number(e.target.value)))} style={{ width: 110 }}/></label>
<label style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>{`Server's secret: ${b}`}<input type='range' min='0' max='3' step='1' aria-valuetext={`${b}`} value={SECRETS.indexOf(b)} onChange={e => setB(SECRETS.at(Number(e.target.value)))} style={{ width: 110 }}/></label>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>Each side picks a secret number and tells nobody, not even the other side. Everyone may know the 5 and the 23.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Each makes a public value from its secret and sends it in the open. Anyone on the path can read both.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Each combines the other's public value with its own secret, and gets the same key. Someone who read both public values still lacks a secret, and real numbers are far too big to try them all.</span>}
{step === 4 && <span data-claude-text-id='say-4'>From here on, everything is locked with that key. The server sends its certificate, and a signature it made with the certificate's private key.</span>}
{step === 5 && <span data-claude-text-id='say-5'>The client makes its three checks on the certificate, then checks the signature with the public key in it. Those two keys only prove who the server is. They never encrypt your data.</span>}
</div>
</div>
</div>;
};
