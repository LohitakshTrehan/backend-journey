const LAST = 4;
const after = step => { const row = step >= 1 && step < 3, own = step >= 1 && step < 3; return { row, own, session: row ? 200 : 401, jwt: step >= 1 ? 200 : 401 }; };
export default () => {
const [step, setStep] = useState(LAST);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const now = after(step), thief = step === 4;
const ya = 96, yb = 252;
const box = (x, y, w, h, dash) => <rect x={x} y={y} width={w} height={h} rx='8' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray={dash ? '4 4' : 'none'}/>;
const hot = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>;
const go = (x1, y, x2, back) => <path d={`M${back ? x2 : x1} ${y}H${back ? x1 + 2 : x2 - 2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#jwt-arrow)'/>;
const senders = (y, tag) => <g><g opacity={step === 4 ? 0.4 : 1}>{step < 4 ? hot(24, y, 196, 46) : box(24, y, 196, 46, false)}<text x='38' y={y + 19} fontWeight='600' fill={ink}>Your browser</text><text x='38' y={y + 36} fontSize='12' fill={ink}>{now.own ? tag : 'nothing left'}</text></g><g opacity={thief ? 1 : 0.4}>{thief ? hot(24, y + 56, 196, 46) : box(24, y + 56, 196, 46, false)}<text x='38' y={y + 75} fontWeight='600' fill={ink}>A thief</text><text x='38' y={y + 92} fontSize='12' fill={ink}>{thief ? 'a copy from before sign-out' : 'has copied it'}</text></g></g>;
const sy = y => y + (thief ? 79 : 23);
const answer = (y, code) => <g><text x='256' y={sy(y) - 8} textAnchor='middle' fontSize='12' fill={ink}>{step === 3 ? 'sign out' : 'token'}</text>{go(220, sy(y), 292, step === 1)}{(step === 2 || thief) && <text x='308' y={y + 90} fontWeight='600' fill={ink}>{code === 200 ? thief ? 'answers 200: let in' : 'answers 200' : 'answers 401: refused'}</text>}</g>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
const off = bad;
return <div>
<svg viewBox='0 0 760 376' role='img' aria-label='Signing out kills every copy of a session token, but only your own copy of a JWT' fontSize='13'>
<defs><marker id='jwt-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Signing out kills every copy of a session token, but only your own copy of a JWT</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The same four events, for each kind of token.</text>
<g data-claude-anchor='session'><text data-claude-text-id='row-session' x='24' y='86' fontWeight='600' fill={ink}>Session in a cookie</text>{senders(ya, 'a cookie: a random token')}{answer(ya, now.session)}
{box(294, ya, 214, 102, false)}<text data-claude-text-id='s-server' x='308' y={ya + 24} fontWeight='600' fill={ink}>Your server</text>
{step === 1 && <text data-claude-text-id='s1' x='308' y={ya + 48} fontSize='12' fill={ink}>makes a token, stores its hash</text>}{step === 2 && <text data-claude-text-id='s2' x='308' y={ya + 48} fontSize='12' fill={ink}>looks up the token's hash: found</text>}{step === 3 && <text data-claude-text-id='s3' x='308' y={ya + 48} fontSize='12' fill={ink}>deletes the row</text>}{step === 4 && <text data-claude-text-id='s4' x='308' y={ya + 48} fontSize='12' fill={ink}>looks up the token's hash: gone</text>}
{go(508, ya + 51, 566, false)}{box(568, ya + 20, 168, 62, false)}<text data-claude-text-id='s-table' x='582' y={ya + 44} fontWeight='600' fill={ink}>Table: sessions</text><text x='582' y={ya + 64} fontSize='12' fill={ink}>{now.row ? '1 row, for this token' : 'no row for it'}</text></g>
<g data-claude-anchor='jwt'><text data-claude-text-id='row-jwt' x='24' y='242' fontWeight='600' fill={ink}>JWT</text>{senders(yb, 'a signed token')}{answer(yb, now.jwt)}
{thief && <rect x='294' y={yb} width='214' height='102' rx='8' fill={off} fillOpacity='0.12' stroke={off} strokeWidth='2'/>}{!thief && box(294, yb, 214, 102, false)}<text data-claude-text-id='j-server' x='308' y={yb + 24} fontWeight='600' fill={ink}>Your server</text>
{step === 1 && <text data-claude-text-id='j1' x='308' y={yb + 48} fontSize='12' fill={ink}>signs a token, stores nothing</text>}{(step === 2 || step === 4) && <text data-claude-text-id='j2' x='308' y={yb + 48} fontSize='12' fill={ink}>signature good, not expired</text>}{step === 3 && <text data-claude-text-id='j3' x='308' y={yb + 48} fontSize='12' fill={ink}>has nothing to delete</text>}{step === 4 && <text data-claude-text-id='j4' x='308' y={yb + 68} fontSize='12' fill={ink}>valid until it expires</text>}
<text data-claude-text-id='j-none' x='568' y={yb + 55} fill={quiet}>no table to ask</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 1 && <span data-claude-text-id='is-1'>1. You sign in</span>}{step === 2 && <span data-claude-text-id='is-2'>2. You ask for your notes</span>}{step === 3 && <span data-claude-text-id='is-3'>3. You sign out</span>}{step === 4 && <span data-claude-text-id='is-4'>4. The thief sends the copy</span>}</div>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} disabled={step === 1} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === LAST ? 0.45 : 1 }} disabled={step === LAST} onClick={() => setStep(s => Math.min(LAST, s + 1))}>Next</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>One server remembers the token. The other only signs it. Then someone copies it from your browser.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The session costs a lookup on every request. The JWT costs a signature check.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Your browser forgets both tokens. Only the session had something on the server to delete.</span>}
{step === 4 && <span data-claude-text-id='say-4'>With no row, the session's copy is worthless. Nothing in the JWT says you signed out, so its copy still works.</span>}
</div>
</div>
</div>;
};
