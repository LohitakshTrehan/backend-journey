const COOKIE = ['a cookie with state,', 'nonce and the verifier'];
const browserHolds = s => s === 1 ? ['nothing yet'] : s === 9 ? ['the session cookie'] : s === 4 || s === 5 ? [...COOKIE, 'and the one-time code'] : COOKIE;
const serverHolds = s => s === 5 || s === 6 ? ['its client secret', 'the code', 'all that the cookie holds'] : s === 7 || s === 8 ? ['its client secret', 'all that the cookie holds', 'the ID token'] : s === 9 ? ['its client secret', 'your session'] : ['its client secret'];
const googleHolds = s => s === 0 || s === 3 || s === 4 ? ['its private key', 'state, nonce, challenge'] : s === 5 || s === 6 ? ['its private key', 'nonce and challenge'] : ['its private key'];
export default () => {
const [step, setStep] = useState(0);
const xB = 124, xA = 392, xG = 648, bottom = 610;
const edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)';
const dim = n => ({ opacity: step === 0 || step >= n ? 1 : 0.25, transition: 'opacity 0.3s ease' });
const w = n => step === n ? 600 : 400;
const lane = (x, life) => <g><rect x={x - 88} y='66' width='176' height='94' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><path d={life} fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray='4 4'/></g>;
const holds = (x, list) => list.map((t, i) => <text key={t} x={x} y={112 + i * 17} textAnchor='middle' fontSize='12' fill={ink}>{t}</text>);
const arrow = (n, y, from, to) => <path d={`M${from} ${y}H${to + (to > from ? -2 : 2)}`} fill='none' stroke={step === n ? accent : line} strokeWidth={step === n ? 2.5 : 1.5} markerEnd={step === n ? 'url(#oidc-arrow-on)' : 'url(#oidc-arrow)'}/>;
const check = (x, y, half) => <rect x={x - half} y={y} width={half * 2} height='44' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 618' role='img' aria-label='Three checks guard one sign-in, and Google makes one of them' fontSize='13'>
<defs><marker id='oidc-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='oidc-arrow-on' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Three checks guard one sign-in, and Google makes one of them</text>
{step === 0 && <text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. The boxes on top list what each side holds while you sign in at Google.</text>}{step > 0 && <text data-claude-text-id='subtitle-step' x='24' y='50' fill={quiet}>Time runs down. The boxes on top list what each side holds at this step.</text>}
<g data-claude-anchor='lane-browser'>{lane(xB, `M${xB} 160V${bottom}`)}<text data-claude-text-id='lane-browser-name' x={xB} y='89' textAnchor='middle' fontWeight='600' fill={ink}>Browser</text>{holds(xB, browserHolds(step))}</g>
<g data-claude-anchor='lane-app'>{lane(xA, `M${xA} 160V347M${xA} 393V515M${xA} 561V${bottom}`)}<text data-claude-text-id='lane-app-name' x={xA} y='89' textAnchor='middle' fontWeight='600' fill={ink}>Notes app server</text>{holds(xA, serverHolds(step))}</g>
<g data-claude-anchor='lane-google'>{lane(xG, `M${xG} 160V431M${xG} 477V${bottom}`)}<text data-claude-text-id='lane-google-name' x={xG} y='89' textAnchor='middle' fontWeight='600' fill={ink}>Google</text>{holds(xG, googleHolds(step))}</g>
<g data-claude-anchor='step-1' style={dim(1)}>{arrow(1, 194, xB, xA)}<text data-claude-text-id='s1' x={(xB + xA) / 2} y='186' textAnchor='middle' fontWeight={w(1)} fill={ink}>1 · GET /auth/google</text></g>
<g data-claude-anchor='step-2' style={dim(2)}>{arrow(2, 230, xA, xB)}<text data-claude-text-id='s2' x={(xB + xA) / 2} y='222' textAnchor='middle' fontWeight={w(2)} fill={ink}>2 · redirect: state, nonce, challenge</text></g>
<g data-claude-anchor='step-3' style={dim(3)}>{arrow(3, 266, xB, xG)}<text data-claude-text-id='s3' x={(xA + xG) / 2} y='258' textAnchor='middle' fontWeight={w(3)} fill={ink}>3 · you sign in and agree</text></g>
<g data-claude-anchor='step-4' style={dim(4)}>{arrow(4, 302, xG, xB)}<text data-claude-text-id='s4' x={(xA + xG) / 2} y='294' textAnchor='middle' fontWeight={w(4)} fill={ink}>4 · redirect: a code and state</text></g>
<g data-claude-anchor='step-5' style={dim(5)}>{arrow(5, 338, xB, xA)}<text data-claude-text-id='s5' x={(xB + xA) / 2} y='330' textAnchor='middle' fontWeight={w(5)} fill={ink}>5 · callback: code, state, the cookie</text>{check(xA, 348, 116)}<text data-claude-text-id='c1' x={xA} y='366' textAnchor='middle' fontWeight='600' fill={ink}>Check: state</text><text data-claude-text-id='c1-is' x={xA} y='383' textAnchor='middle' fontSize='12' fill={ink}>the URL's matches the cookie's</text></g>
<g data-claude-anchor='step-6' style={dim(6)}>{arrow(6, 422, xA, xG)}<text data-claude-text-id='s6' x={(xA + xG) / 2} y='414' textAnchor='middle' fontWeight={w(6)} fill={ink}>6 · code, client secret, verifier</text>{check(xG, 432, 88)}<text data-claude-text-id='c2' x={xG} y='450' textAnchor='middle' fontWeight='600' fill={ink}>Check: PKCE</text><text data-claude-text-id='c2-is' x={xG} y='467' textAnchor='middle' fontSize='12' fill={ink}>the verifier's hash matches</text></g>
<g data-claude-anchor='step-7' style={dim(7)}>{arrow(7, 506, xG, xA)}<text data-claude-text-id='s7' x={(xA + xG) / 2} y='498' textAnchor='middle' fontWeight={w(7)} fill={ink}>7 · a signed ID token</text></g>
<g data-claude-anchor='step-8' style={dim(8)}>{check(xA, 516, 116)}<text data-claude-text-id='s8' x={xA} y='534' textAnchor='middle' fontWeight='600' fill={ink}>8 · Check: the ID token</text><text data-claude-text-id='s8-sub' x={xA} y='551' textAnchor='middle' fontSize='12' fill={ink}>signature, iss, aud, exp, nonce</text></g>
<g data-claude-anchor='step-9' style={dim(9)}>{arrow(9, 592, xA, xB)}<text data-claude-text-id='s9' x={(xB + xA) / 2} y='584' textAnchor='middle' fontWeight={w(9)} fill={ink}>9 · a session cookie, redirect to /</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === 9 ? 0.45 : 1 }} disabled={step === 9} onClick={() => setStep(s => Math.min(9, s + 1))}>Next</button>
<span>{step === 0 ? 'All nine steps' : `Step ${step} of 9`}</span></div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>The blue boxes are the three checks. Press Next to see what each side holds along the way.</span>}
{step === 1 && <span data-claude-text-id='say-1'>You press the sign-in button.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Your server makes state, nonce and the verifier, puts all three in the cookie, and keeps none of them. The redirect carries state, nonce and the challenge, which is only the verifier's hash.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Google asks for your password, not the notes app. It keeps the nonce and the challenge with this sign-in.</span>}
{step === 4 && <span data-claude-text-id='say-4'>Google sends the browser back with a one-time code, and with state as it came.</span>}
{step === 5 && <span data-claude-text-id='say-5'>The browser adds its cookie to the callback. Your server compares the state in the URL with the one in the cookie.</span>}
{step === 6 && <span data-claude-text-id='say-6'>This call goes straight to Google, not through the browser. Google hashes the verifier and compares it with the challenge from step 2.</span>}
{step === 7 && <span data-claude-text-id='say-7'>The ID token says who you are, and carries the nonce from step 2.</span>}
{step === 8 && <span data-claude-text-id='say-8'>Your server checks the token's signature, with a public key it fetches from Google. Then it checks the claims, and compares the nonce with the one in the cookie.</span>}
{step === 9 && <span data-claude-text-id='say-9'>The sign-in's cookie is cleared. From here on, it's a session like any other.</span>}
</div>
</div>
</div>;
};
