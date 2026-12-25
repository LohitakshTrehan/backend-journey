const CLIENT = '203.0.113.9', TYPED = '198.51.100.7', PROXY = 'nginx';
const headerOf = lies => lies ? [TYPED, CLIENT] : [CLIENT];
const reqIp = (lies, trust) => { const all = [PROXY, ...headerOf(lies).reverse()]; return trust === 'unset' ? all.at(0) : trust === 'one' ? all.at(1) : all.at(-1); };
export default () => {
const [lies, setLies] = useState(true);
const [trust, setTrust] = useState('all');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const ip = reqIp(lies, trust), typed = ip === TYPED;
const box = (x, w, y, h, on) => <rect x={x} y={y} width={w} height={h} rx='8' fill={on ? accent : 'none'} fillOpacity='0.12' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/>;
const mark = (x, on) => on ? <g><path d={`M${x} 226V248`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#xff-arrow)'/><text x={x} y='266' textAnchor='middle' fontWeight='600' fill={typed ? bad : ink}>{typed ? 'req.ip, made up' : 'req.ip'}</text></g> : null;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 290' role='img' aria-label='Only the last address was written by your own proxy' fontSize='13'>
<defs><marker id='xff-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Only the last address was written by your own proxy</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>X-Forwarded-For as it reaches Express. nginx adds, at the end, the address it saw. Blue: what Express takes.</text>
<g data-claude-anchor='path'>{box(24, 206, 70, 52, false)}<text data-claude-text-id='client' x='127' y='92' textAnchor='middle' fontWeight='600' fill={ink}>The client</text><text data-claude-text-id='client-ip' x='127' y='111' textAnchor='middle' fontSize='12' fill={quiet}>at 203.0.113.9</text>
{box(290, 180, 70, 52, false)}<text data-claude-text-id='nginx' x='380' y='92' textAnchor='middle' fontWeight='600' fill={ink}>nginx</text><text data-claude-text-id='nginx-is' x='380' y='111' textAnchor='middle' fontSize='12' fill={quiet}>your own proxy</text>
{box(530, 206, 70, 52, false)}<text data-claude-text-id='express' x='633' y='92' textAnchor='middle' fontWeight='600' fill={ink}>Express</text><text x='633' y='111' textAnchor='middle' fontSize='12' fill={quiet}>{trust === 'unset' ? 'trust proxy not set' : `trust proxy: ${trust === 'one' ? '1' : 'true'}`}</text>
<path d='M230 96H288' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#xff-arrow)'/><path d='M470 96H528' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#xff-arrow)'/></g>
<g data-claude-anchor='header'><text data-claude-text-id='header-name' x={lies ? 24 : 264} y='158' fill={ink}>X-Forwarded-For</text>
{lies ? <g>{box(24, 206, 172, 52, typed)}<text data-claude-text-id='typed-ip' x='127' y='194' textAnchor='middle' fontWeight='600' fill={ink}>198.51.100.7</text><text data-claude-text-id='typed-by' x='127' y='213' textAnchor='middle' fontSize='12' fill={quiet}>the client wrote this</text></g> : <g fontSize='12'><text data-claude-text-id='sent-none' x='127' y='194' textAnchor='middle' fill={quiet}>the client sent</text><text data-claude-text-id='sent-none-b' x='127' y='211' textAnchor='middle' fill={quiet}>no X-Forwarded-For</text></g>}
{box(264, 206, 172, 52, ip === CLIENT)}<text data-claude-text-id='seen-ip' x='367' y='194' textAnchor='middle' fontWeight='600' fill={ink}>203.0.113.9</text><text data-claude-text-id='seen-by' x='367' y='213' textAnchor='middle' fontSize='12' fill={quiet}>nginx wrote this</text></g>
<g data-claude-anchor='connection'><text data-claude-text-id='connection' x='530' y='158' fill={ink}>The connection itself</text>{box(530, 206, 172, 52, ip === PROXY)}<text data-claude-text-id='own-ip' x='633' y='194' textAnchor='middle' fontWeight='600' fill={ink}>nginx's own address</text><text data-claude-text-id='own-by' x='633' y='213' textAnchor='middle' fontSize='12' fill={quiet}>the same for every client</text></g>
{mark(127, typed)}{mark(367, ip === CLIENT)}{mark(633, ip === PROXY)}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{ip === PROXY ? "req.ip is nginx's own address, whoever the client is" : typed ? `req.ip is ${ip}: whatever the client typed` : `req.ip is ${ip}: the address nginx saw`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!lies} style={btn(!lies)} onClick={() => setLies(false)}>An honest client</button>
<button type='button' aria-pressed={lies} style={btn(lies)} onClick={() => setLies(true)}>One that lies</button>
<span data-claude-text-id='setting' style={{ marginLeft: 12 }}>trust proxy:</span>
<button type='button' aria-pressed={trust === 'unset'} style={btn(trust === 'unset')} onClick={() => setTrust('unset')}>Not set</button>
<button type='button' aria-pressed={trust === 'one'} style={btn(trust === 'one')} onClick={() => setTrust('one')}>1</button>
<button type='button' aria-pressed={trust === 'all'} style={btn(trust === 'all')} onClick={() => setTrust('all')}>true</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{trust === 'unset' && <span data-claude-text-id='say-unset'>Express trusts nobody, so it ignores the header and takes the address the connection came from.</span>}
{trust === 'one' && lies && <span data-claude-text-id='say-one-lie'>Express trusts one proxy, nginx, so it takes the last address: the one nginx saw for itself. The typed one is ignored.</span>}
{trust === 'one' && !lies && <span data-claude-text-id='say-one'>Express trusts one proxy, nginx, so it takes the last address, which nginx wrote.</span>}
{trust === 'all' && lies && <span data-claude-text-id='say-all-lie'>Express trusts every address in the header, so it takes the first. Nobody checked that one.</span>}
{trust === 'all' && !lies && <span data-claude-text-id='say-all'>There is only one address, so the first is also the last. With honest clients, true and 1 look the same.</span>}
</div>
</div>
</div>;
};
