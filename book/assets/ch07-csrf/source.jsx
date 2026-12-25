const SENDERS = [
{ id: 'own', button: 'Your page', name: 'notes.example', how: 'your page, with fetch', where: "in your user's browser", origin: 'https://notes.example', type: 'application/json', cookie: 'your session', site: 'same-origin' },
{ id: 'form', button: 'evil.example, a form', name: 'evil.example', how: 'a hidden form', where: "in your user's browser", origin: 'https://evil.example', type: 'application/x-www-form-urlencoded', cookie: 'none: SameSite=Lax held it back', site: 'cross-site' },
{ id: 'fetch', button: 'evil.example, a script', name: 'evil.example', how: 'fetch, with JSON', where: "in your user's browser", origin: 'https://evil.example', type: 'none: this only asks permission', cookie: 'none: a preflight never has one', site: 'cross-site' },
{ id: 'sibling', button: 'evil.notes.example, a form', name: 'evil.notes.example', how: 'a hidden form', where: "in your user's browser", origin: 'https://evil.notes.example', type: 'application/x-www-form-urlencoded', cookie: 'your session: same site', site: 'same-site' },
{ id: 'curl', button: 'curl', name: 'curl', how: 'any headers it likes', where: "on the attacker's laptop", origin: 'https://notes.example', type: 'application/json', cookie: 'none to send', site: 'not sent' }];
const verdict = (s, on) => { if (s.id === 'fetch') return { gate: 0, status: 0 }; if (on && s.origin !== 'https://notes.example') return { gate: 1, status: 403 }; if (s.type !== 'application/json') return { gate: 2, status: 415 }; if (!s.cookie.startsWith('your session')) return { gate: 3, status: 401 }; return { gate: 4, status: 201 }; };
export default () => {
const [who, setWho] = useState('sibling');
const [on, setOn] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const s = SENDERS.find(x => x.id === who), end = verdict(s, on);
const yy = i => 104 + i * 62;
const field = (i, label, value, hot) => <g><rect x='248' y={yy(i)} width='256' height='50' rx='8' fill={hot ? accent : 'none'} fillOpacity='0.12' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/><text x='262' y={yy(i) + 20} fontSize='12' fill={quiet}>{label}</text><text x='262' y={yy(i) + 39} fontSize='12' fontWeight={hot ? 600 : 400} fill={ink}>{value}</text></g>;
const said = n => end.gate === 0 ? 'no POST arrives' : n === 1 && !on ? 'switched off' : end.gate > n ? 'yes' : end.gate === n ? `no: ${end.status}` : 'not reached';
const gate = (n, q) => { const hot = end.gate === n, dim = end.gate < n || (n === 1 && !on); return <g opacity={dim ? 0.45 : 1}><rect x='546' y={yy(n - 1)} width='190' height='50' rx='8' fill={hot ? accent : 'none'} fillOpacity='0.12' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25} strokeDasharray={n === 1 && !on ? '4 4' : 'none'}/><text x='560' y={yy(n - 1) + 20} fontWeight='600' fill={ink}>{q}</text><text x='560' y={yy(n - 1) + 39} fontSize='12' fontWeight={hot ? 600 : 400} fill={ink}>{said(n)}</text><path d={`M504 ${yy(n - 1) + 25}H544`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#csrf-arrow)'/></g>; };
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 356' role='img' aria-label='The browser says who is asking, and your server decides on that' fontSize='13'>
<defs><marker id='csrf-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The browser says who is asking, and your server decides on that</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One request that would change a note, sent to notes.example. Your user is signed in there.</text>
<text data-claude-text-id='h-who' x='24' y='92' fontWeight='600' fill={ink}>Who sends it</text><text data-claude-text-id='h-says' x='248' y='92' fontWeight='600' fill={ink}>What the request says</text><text data-claude-text-id='h-asks' x='546' y='92' fontWeight='600' fill={ink}>What your server asks</text>
<g data-claude-anchor='sender'><rect x='24' y='104' width='180' height='82' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x='38' y='127' fontWeight='600' fill={ink}>{s.name}</text><text x='38' y='148' fontSize='12' fill={ink}>{s.how}</text><text x='38' y='168' fontSize='12' fill={quiet}>{s.where}</text><path d='M204 129H246' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#csrf-arrow)'/></g>
<g data-claude-anchor='request'>{field(0, 'Origin', s.origin, end.gate === 1)}{field(1, 'Content-Type', s.type, end.gate === 2)}{field(2, 'Cookie', s.cookie, end.gate === 3)}{field(3, 'Sec-Fetch-Site', s.site, false)}</g>
<g data-claude-anchor='gates'>{gate(1, '1 · Is the origin yours?')}{gate(2, '2 · Is the body JSON?')}{gate(3, '3 · Is it signed in?')}<text data-claude-text-id='sfs-1' x='560' y={yy(3) + 20} fontSize='12' fill={quiet}>asked only when the</text><text data-claude-text-id='sfs-2' x='560' y={yy(3) + 38} fontSize='12' fill={quiet}>request has no Origin</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{end.status === 201 ? 'Accepted' : end.status === 0 ? 'The POST is never sent: the browser stops it' : `Refused, with a ${end.status}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{SENDERS.map(x => <button key={x.id} type='button' aria-pressed={who === x.id} style={btn(who === x.id)} onClick={() => setWho(x.id)}>{x.button}</button>)}
<button type='button' aria-pressed={!on} style={btn(!on)} onClick={() => setOn(v => !v)}>Switch off the Origin check</button></div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{who === 'own' && !on && <span data-claude-text-id='say-own-off'>Your own page passes the two that are left.</span>}
{who === 'own' && on && <span data-claude-text-id='say-own'>Your own page passes all three. A protection that stops your users is a bug too.</span>}
{who === 'form' && on && <span data-claude-text-id='say-form'>All three defenses hold here: no cookie, an origin that isn't yours, and a body that isn't JSON. The origin is checked first.</span>}
{who === 'form' && !on && <span data-claude-text-id='say-form-off'>The next one still holds: a form can't send JSON. Behind that, there's no cookie either.</span>}
{who === 'fetch' && <span data-claude-text-id='say-fetch'>To send JSON, a script on another site must ask first, with an OPTIONS request. Your server's answer doesn't name evil.example, so the browser never sends the POST.</span>}
{who === 'sibling' && on && <span data-claude-text-id='say-sibling'>A subdomain is the same site, so SameSite=Lax sends the cookie. It isn't the same origin, though, and that gives it away.</span>}
{who === 'sibling' && !on && <span data-claude-text-id='say-sibling-off'>The cookie is there, so only the JSON rule is left to stop it.</span>}
{who === 'curl' && <span data-claude-text-id='say-curl'>curl can claim any origin, but it doesn't have your user's cookie. Only their own browser does.</span>}
</div>
</div>
</div>;
};
