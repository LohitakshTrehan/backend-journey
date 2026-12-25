const MOST = 9;
const opening = { made: 5, disk: 3, up: 'running', last: 'put' };
const empty = { made: 0, disk: 0, up: 'running', last: 'none' };
const after = (event, s) => event === 'put' ? { ...s, made: s.made + 1, last: 'put' } : event === 'fsync' || event === 'wait' ? { ...s, disk: s.made, last: event } : event === 'kill' ? { ...s, up: 'killed', last: 'kill' } : { ...s, up: 'off', last: 'power' };
const span = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
const named = (from, to) => to - from > 2 ? `k${from} to k${to}` : to - from === 2 ? `k${from}, k${from + 1} and k${to}` : to - from === 1 ? `k${from} and k${to}` : `k${to}`;
const found = s => s.up === 'off' ? s.disk : s.made;
export default () => {
const [s, setS] = useState(opening);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const risky = s.made - s.disk, running = s.up === 'running', off = s.up === 'off', which = named(s.disk + 1, s.made), many = `${s.made} record${s.made === 1 ? '' : 's'}`;
const chip = (n, i, bx, look) => { const x = bx + 12 + (i % 3) * 60, y = 146 + Math.floor(i / 3) * 36, col = look === 'risky' ? accent : look === 'lost' ? bad : edge; return <g key={n}><rect x={x} y={y} width='54' height='28' rx='8' fill={look === '' ? 'none' : col} fillOpacity='0.14' stroke={col} strokeWidth={look === '' ? 1.25 : 2} strokeDasharray={look === 'lost' ? '4 4' : 'none'}/><text x={x + 27} y={y + 19} textAnchor='middle' fill={ink}>{`k${n}`}</text></g>; };
const box = (x, dead) => <rect x={x} y='84' width='200' height='176' rx='8' fill={dead ? tint : 'none'} stroke={edge} strokeWidth='1.25'/>;
const arrow = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#durable-arrow)'/>;
const btn = gone => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: gone ? 0.45 : 1 });
const act = event => setS(o => after(event, o));
const noPut = !running || s.made === MOST, noSync = !running || risky === 0, noWait = off || risky === 0, noKill = !running || s.made === 0, noPower = off || s.made === 0;
return <div>
<svg viewBox='0 0 760 356' role='img' aria-label='kill -9 loses nothing; a power cut loses what is not on the disk yet' fontSize='13'>
<defs><marker id='durable-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>kill -9 loses nothing; a power cut loses what isn't on the disk yet</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Put hands its record to the kernel with write(). Records in blue are in memory only, so far.</text>
<g data-claude-anchor='program'>{box(24, !running)}<text data-claude-text-id='program-name' x='36' y='108' fontWeight='600' fill={ink}>Your program</text><text x='36' y='128' fontSize='12' fill={quiet}>{running ? "its index: where each key is" : 'gone, and its index with it'}</text>{running && span(1, s.made).map((n, i) => chip(n, i, 24, ''))}</g>
<g data-claude-anchor='page-cache'>{box(280, off)}<text data-claude-text-id='cache-name' x='292' y='108' fontWeight='600' fill={ink}>Page cache</text><text x='292' y='128' fontSize='12' fill={quiet}>{!off ? "the kernel's memory" : risky > 0 ? 'gone, with what only it had' : 'gone with the power'}</text>{off ? span(s.disk + 1, s.made).map((n, i) => chip(n, i, 280, 'lost')) : span(1, s.made).map((n, i) => chip(n, i, 280, n > s.disk ? 'risky' : ''))}</g>
<g data-claude-anchor='disk'>{box(536, false)}<text data-claude-text-id='disk-name' x='548' y='108' fontWeight='600' fill={ink}>The disk</text><text data-claude-text-id='disk-note' x='548' y='128' fontSize='12' fill={quiet}>keeps its data without power</text>{span(1, s.disk).map((n, i) => chip(n, i, 536, ''))}</g>
<g data-claude-anchor='ways' fontSize='12'>{arrow('M224 172H278')}{arrow('M480 172H534')}<text data-claude-text-id='write' x='251' y='162' textAnchor='middle' fill={ink}>write()</text><text data-claude-text-id='fsync' x='507' y='162' textAnchor='middle' fill={ink}>fsync,</text><text data-claude-text-id='or-time' x='507' y='190' textAnchor='middle' fill={ink}>or 35 s</text></g>
<g data-claude-anchor='reach' fill='none' stroke={ink} strokeWidth='1.5'><path d='M24 270V278H224V270'/><path d='M24 304V312H480V304'/></g>
<text data-claude-text-id='reach-kill' x='124' y='296' textAnchor='middle' fill={ink}>kill -9 empties this</text><text data-claude-text-id='reach-power' x='252' y='330' textAnchor='middle' fill={ink}>a power cut empties both</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{s.made === 0 ? 'Nothing written yet' : running ? (risky > 0 ? `kill -9 now loses 0 records. A power cut can lose ${risky}: ${which}.` : 'kill -9 now loses 0 records, and so does a power cut') : found(s) === s.made ? `A fresh Open finds ${s.made === 1 ? 'the one record' : s.made === 2 ? 'both records' : `all ${many}`}` : `A fresh Open finds ${found(s)} of ${many}: ${which} ${risky > 1 ? 'are' : 'is'} gone`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={noPut} style={btn(noPut)} onClick={() => act('put')}>Put</button>
<button type='button' disabled={noSync} style={btn(noSync)} onClick={() => act('fsync')}>fsync</button>
<button type='button' disabled={noWait} style={btn(noWait)} onClick={() => act('wait')}>Wait 35 s</button>
<button type='button' disabled={noKill} style={btn(noKill)} onClick={() => act('kill')}>kill -9</button>
<button type='button' disabled={noPower} style={btn(noPower)} onClick={() => act('power')}>Power cut</button>
<button type='button' disabled={s.last === 'none'} style={btn(s.last === 'none')} onClick={() => setS(empty)}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'none' && <span data-claude-text-id='say-none'>Write a few records with Put.</span>}
{s.last === 'put' && <span data-claude-text-id='say-put'>write() returned as soon as the page cache had the record. The disk gets it later.</span>}
{s.last === 'fsync' && <span data-claude-text-id='say-fsync'>fsync made the kernel send the file's data to the disk, and waited until the disk said it was stored.</span>}
{s.last === 'wait' && <span data-claude-text-id='say-wait'>Linux did it unasked: by default, a thread wakes every 5 seconds and writes out what is older than 30.</span>}
{s.last === 'kill' && risky > 0 && <span data-claude-text-id='say-kill'>Only your program died. The page cache is the kernel's, and it still holds every record. A power cut now could still lose what's in blue.</span>}
{s.last === 'kill' && risky === 0 && <span data-claude-text-id='say-kill-safe'>Only your program died. The page cache still holds every record, and so does the disk.</span>}
{off && risky > 0 && <span data-claude-text-id='say-power'>The page cache was memory, so it went with the power. Only what had reached the disk is left.</span>}
{off && risky === 0 && <span data-claude-text-id='say-power-safe'>The page cache went with the power, but every record was on the disk already.</span>}
</div>
</div>
</div>;
};
