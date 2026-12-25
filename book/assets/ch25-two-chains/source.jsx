const BASE = { users: 10e6, reads: 20, writes: 2, peak: 3, bytes: 2000, speed: 1000 };
const CHANGES = [['users', 'Users'], ['reads', 'Reads'], ['writes', 'Writes'], ['peak', 'Peak'], ['bytes', 'Bytes per write'], ['speed', 'One process']];
const doubled = key => key === '' ? BASE : { ...BASE, [key]: Object.entries(BASE).find(e => e.at(0) === key).at(1) * 2 };
const estimate = n => { const average = n.users * (n.reads + n.writes) / 86400, peak = average * n.peak, day = n.users * n.writes * n.bytes, years = day * 365 * 5; return { ...n, each: n.reads + n.writes, average, peakLoad: peak, share: n.speed * 0.7, servers: Math.ceil(peak / (n.speed * 0.7)) + 1, day, kept: years, storage: years * 3 }; };
const rate = n => `${Number(n.toPrecision(3)).toLocaleString('en-US')} a second`;
export default () => {
const [key, setKey] = useState('');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const was = estimate(BASE), is = estimate(doubled(key));
const box = (id, x, y, w, moved, value, detail) => <g data-claude-anchor={`box-${id}`}><rect x={x} y={y} width={w} height='56' rx='8' fill={moved ? accent : 'none'} fillOpacity='0.14' stroke={moved ? accent : edge} strokeWidth={moved ? 2 : 1.25}/><text x={x + w / 2} y={y + 24} textAnchor='middle' fontWeight='600' fill={ink}>{value}</text><text x={x + w / 2} y={y + 42} textAnchor='middle' fontSize='12' fill={quiet}>{detail}</text></g>;
const line = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#chain-arrow)'/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 10px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const end = key === '' ? `${is.servers} servers, ${is.storage / 1e12} TB` : `${is.servers === was.servers ? `Still ${is.servers} servers` : `${is.servers} servers, not ${was.servers}`}, and ${is.storage === was.storage ? 'still ' : ''}${is.storage / 1e12} TB${is.storage === was.storage ? '' : `, not ${was.storage / 1e12}`}`;
return <div>
<svg viewBox='0 0 760 344' role='img' aria-label='Two chains: requests size the servers, and writes size the storage' fontSize='13'>
<defs><marker id='chain-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two chains: requests size the servers, and writes size the storage</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The load comes from the left, one guess at a time. One process's speed, at the right, comes from a load test.</text>
{line('M80 170V108H162')}{line('M80 226V288H162')}{line('M288 108H314')}{line('M440 108H466')}{line('M592 108H618')}{line('M678 160V138')}{line('M288 288H314')}{line('M440 288H466')}{line('M592 288H618')}
{box('users', 24, 170, 112, is.users !== was.users, `${is.users / 1e6} million`, 'users a day')}
{box('each', 164, 80, 124, is.each !== was.each, `${is.each} a day each`, `${is.reads} reads, ${is.writes} writes`)}
{box('average', 316, 80, 124, is.average !== was.average, rate(is.average), '÷ 86,400 seconds')}
{box('peak', 468, 80, 124, is.peakLoad !== was.peakLoad, rate(is.peakLoad), `× ${is.peak} at the peak`)}
{box('servers', 620, 80, 116, key === '' || is.servers !== was.servers, `${is.servers} servers`, `÷ ${is.share.toLocaleString('en-US')}, + 1 spare`)}
<g data-claude-anchor='box-process'><rect x='620' y='162' width='116' height='72' rx='8' fill={is.speed !== was.speed ? accent : 'none'} fillOpacity='0.14' stroke={is.speed !== was.speed ? accent : edge} strokeWidth={is.speed !== was.speed ? 2 : 1.25}/><text data-claude-text-id='process' x='678' y='184' textAnchor='middle' fontSize='12' fill={quiet}>one process</text><text x='678' y='203' textAnchor='middle' fontWeight='600' fill={ink}>{rate(is.speed)}</text><text data-claude-text-id='process-share' x='678' y='221' textAnchor='middle' fontSize='12' fill={quiet}>used at 70%</text></g>
{box('writes', 164, 260, 124, is.writes !== was.writes, `${is.writes} a day each`, 'the writes alone')}
{box('day', 316, 260, 124, is.day !== was.day, `${is.day / 1e9} GB a day`, `× ${is.bytes / 1000} KB a write`)}
{box('kept', 468, 260, 124, is.kept !== was.kept, `${is.kept / 1e12} TB`, '× 5 years')}
{box('storage', 620, 260, 116, key === '' || is.storage !== was.storage, `${is.storage / 1e12} TB`, '× 3 copies')}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{end}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<span data-claude-text-id='double'>Double:</span>
{CHANGES.map(c => <button key={c.at(0)} type='button' aria-pressed={key === c.at(0)} style={btn(key === c.at(0))} onClick={() => setKey(c.at(0))}>{c.at(1)}</button>)}
<button type='button' disabled={key === ''} style={{ ...btn(false), opacity: key === '' ? 0.45 : 1 }} onClick={() => setKey('')}>Reset</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{key === '' && <span data-claude-text-id='say-base'>Blue marks the two answers. Double an input, and blue marks everything it moves.</span>}
{key === 'users' && <span data-claude-text-id='say-users'>More users move both chains. The servers go to 23, not 24: the one spare doesn't double.</span>}
{key === 'reads' && <span data-claude-text-id='say-reads'>Reads are most of the requests, so the servers nearly double. A read leaves nothing behind to store.</span>}
{key === 'writes' && <span data-claude-text-id='say-writes'>Only 1 request in 11 was a write, so one more server is enough. But every write is kept, so the storage doubles.</span>}
{key === 'peak' && <span data-claude-text-id='say-peak'>The busiest hour needs more servers. The day's writes are the same, so the storage is too.</span>}
{key === 'bytes' && <span data-claude-text-id='say-bytes'>Bigger notes fill the disks twice as fast. This estimate counts a server's work in requests, not bytes, so it still says 12.</span>}
{key === 'speed' && <span data-claude-text-id='say-speed'>The load is the same, and each process can carry twice as much of it. Only a new load test could show that: the users can't tell you.</span>}
</div>
</div>
</div>;
};
