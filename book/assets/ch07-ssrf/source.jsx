const outcome = (kind, on) => ({ out: kind === 'page' || kind === 'moved', inside: !on && kind === 'local', meta: !on && (kind === 'meta' || kind === 'moved'), status: kind === 'page' || !on ? 201 : kind === 'moved' ? 422 : 400 });
export default () => {
const [kind, setKind] = useState('local');
const [on, setOn] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const r = outcome(kind, on);
const box = (x, y, w, h, hit) => <g><rect x={x} y={y} width={w} height={h} rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{hit && <rect x={x} y={y} width={w} height={h} rx='8' fill={bad} fillOpacity='0.12' stroke={bad} strokeWidth='2'/>}</g>;
const go = d => <path d={d} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#ssrf-arrow)'/>;
const reach = d => <path d={d} fill='none' stroke={bad} strokeWidth='2.5' markerEnd='url(#ssrf-arrow-bad)'/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const url = kind === 'page' ? 'https://news.example/' : kind === 'local' ? 'http://localhost:9000/admin' : kind === 'meta' ? 'http://169.254.169.254/' : 'https://attacker.example/';
return <div>
<svg viewBox='0 0 760 376' role='img' aria-label='The attacker cannot get in, but your server is in already' fontSize='13'>
<defs><marker id='ssrf-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='ssrf-arrow-bad' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={bad}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The attacker can't get in, but your server is in already</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The attacker sends one URL to import. The arrows show who connects to what.</text>
<g data-claude-anchor='your-network'><rect x='276' y='70' width='460' height='290' rx='10' fill={tint}/><text data-claude-text-id='net' x='720' y='92' textAnchor='end' fontWeight='600' fill={ink}>Your network</text></g>
<g data-claude-anchor='attacker'>{box(24, 128, 176, 52, false)}<text data-claude-text-id='attacker' x='112' y='150' textAnchor='middle' fontWeight='600' fill={ink}>The attacker</text><text data-claude-text-id='attacker-is' x='112' y='168' textAnchor='middle' fontSize='12' fill={quiet}>on the internet</text></g>
<g data-claude-anchor='public-page'>{box(24, 284, 176, 52, false)}<text x='112' y='306' textAnchor='middle' fontWeight='600' fill={ink}>{kind === 'moved' ? 'attacker.example' : 'news.example'}</text><text data-claude-text-id='page-is' x='112' y='324' textAnchor='middle' fontSize='12' fill={quiet}>a public page</text></g>
<g data-claude-anchor='your-server'>{box(300, 104, 220, 240, false)}<text data-claude-text-id='server' x='316' y='92' fontWeight='600' fill={ink}>Your server</text>
<rect x='316' y='120' width='188' height='68' rx='8' fill={on ? accent : 'none'} fillOpacity='0.12' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text data-claude-text-id='route' x='410' y='141' textAnchor='middle' fontWeight='600' fill={ink}>POST /notes/import</text><text x='410' y='159' textAnchor='middle' fontSize='12' fill={ink}>{url}</text><text x='410' y='177' textAnchor='middle' fontSize='12' fill={on ? ink : quiet}>{on ? 'checks it, follows no redirect' : 'fetches whatever it gets'}</text>
{box(364, 272, 140, 52, r.inside)}<text data-claude-text-id='admin' x='434' y='294' textAnchor='middle' fontWeight='600' fill={ink}>localhost:9000</text><text data-claude-text-id='admin-is' x='434' y='312' textAnchor='middle' fontSize='12' fill={ink}>an admin panel</text></g>
<g data-claude-anchor='other-service'>{box(572, 124, 148, 52, false)}<text data-claude-text-id='ten' x='646' y='146' textAnchor='middle' fontWeight='600' fill={ink}>10.0.0.5</text><text data-claude-text-id='ten-is' x='646' y='164' textAnchor='middle' fontSize='12' fill={quiet}>another service</text></g>
<g data-claude-anchor='metadata'>{box(572, 250, 148, 70, r.meta)}<text data-claude-text-id='meta' x='646' y='272' textAnchor='middle' fontWeight='600' fill={ink}>169.254.169.254</text><text data-claude-text-id='meta-is' x='646' y='290' textAnchor='middle' fontSize='12' fill={ink}>cloud metadata, with</text><text data-claude-text-id='meta-has' x='646' y='307' textAnchor='middle' fontSize='12' fill={ink}>your access token</text></g>
<g data-claude-anchor='connections'>{go('M200 154H314')}<path d='M112 180V226H262' fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='4 4'/><path d='M264 220l12 12M276 220l-12 12' fill='none' stroke={bad} strokeWidth='2.5'/>
{r.out && go('M340 188V304H202')}{r.inside && reach('M434 188V270')}{r.meta && reach('M504 154H546V285H570')}</g>
<text data-claude-text-id='outside' x='124' y='218' fontSize='12' fill={ink}>no way in</text>
<text data-claude-text-id='sends' x='238' y='146' textAnchor='middle' fontSize='12' fill={ink}>a URL</text>
{kind === 'moved' && <text data-claude-text-id='moved' x='24' y='356' fontSize='12' fill={ink}>its answer: 302, go to 169.254.169.254</text>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{r.meta || r.inside ? 'Your server reached it for the attacker' : r.status === 201 ? 'Imported' : `Refused, with a ${r.status}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={kind === 'page'} style={btn(kind === 'page')} onClick={() => setKind('page')}>A public page</button>
<button type='button' aria-pressed={kind === 'local'} style={btn(kind === 'local')} onClick={() => setKind('local')}>localhost</button>
<button type='button' aria-pressed={kind === 'meta'} style={btn(kind === 'meta')} onClick={() => setKind('meta')}>Cloud metadata</button>
<button type='button' aria-pressed={kind === 'moved'} style={btn(kind === 'moved')} onClick={() => setKind('moved')}>A page that redirects</button>
<button type='button' aria-pressed={on} style={btn(on)} onClick={() => setOn(v => !v)}>Turn the defenses on</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{kind === 'page' && <span data-claude-text-id='say-page'>What the feature is for. Your server fetches the page and saves its title in a note.</span>}
{kind === 'local' && !on && <span data-claude-text-id='say-local'>Your server makes this request, so localhost is your server. The panel's title comes back to the attacker in a note.</span>}
{kind === 'meta' && !on && <span data-claude-text-id='say-meta'>Only a machine inside can ask this address, and your server is one.</span>}
{(kind === 'local' || kind === 'meta') && on && <span data-claude-text-id='say-blocked'>The address isn't a public one, so your server never connects.</span>}
{kind === 'moved' && !on && <span data-claude-text-id='say-moved'>The URL itself is public. Its answer points inside, and fetch follows it without asking.</span>}
{kind === 'moved' && on && <span data-claude-text-id='say-moved-on'>The page passes the check. Its redirect is refused, so there's no second connection.</span>}
</div>
</div>
</div>;
};
