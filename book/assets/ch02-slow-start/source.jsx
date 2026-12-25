const PACKET = 1460;
const LIMITS = [10, 20, 40, 80];
const deliver = (bytes, used) => { let left = bytes, n = 0; return LIMITS.map((limit, i) => { if (i < used || left <= 0) return { limit, sent: 0, bytes: 0, trip: 0 }; const packets = Math.min(limit, Math.ceil(left / PACKET)), now = Math.min(left, packets * PACKET); left -= now; n += 1; return { limit, sent: packets, bytes: now, trip: n }; }); };
export default () => {
const [kb, setKb] = useState(40);
const [warm, setWarm] = useState(false);
const used = warm ? 3 : 0;
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const rows = deliver(kb * 1000, used), count = rows.filter(r => r.trip > 0).length, base = 212;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const X = i => 24 + i * 180;
return <div>
<svg viewBox='0 0 760 270' role='img' aria-label='Slow start: the limit doubles each round trip, so a new connection can need more of them' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Slow start: the limit doubles each round trip, so a new connection can need more of them</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each square is a packet the sender may send before it must wait. Blue ones carry your response.</text>
<g data-claude-anchor='round-trips'>{rows.map((r, i) => <g key={i}>
{Array.from({ length: r.limit }, (_, k) => <rect key={k} x={X(i) + (k % 10) * 15} y={base - 15 * (Math.floor(k / 10) + 1)} width='12' height='12' rx='2' fill={k < r.sent ? accent : i < used ? tint : 'none'} stroke={k < r.sent ? accent : edge} strokeWidth='1'/>)}
<text x={X(i)} y={base + 22} fontWeight={r.trip > 0 ? 600 : 400} fill={r.trip > 0 ? ink : quiet}>{r.trip > 0 ? `Round trip ${r.trip}` : i < used ? 'Earlier responses' : 'Not needed'}</text>
<text x={X(i)} y={base + 40} fontSize='12' fill={quiet}>{r.trip > 0 ? `${r.sent} of ${r.limit} packets, ${(r.bytes / 1000).toFixed(1)} KB` : `limit: ${r.limit} packets`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 13 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${kb} KB takes ${count} round trip${count === 1 ? '' : 's'} on a ${warm ? 'warm' : 'new'} connection`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 24px', alignItems: 'center' }}>
<label style={{ display: 'flex', gap: 8, alignItems: 'center', whiteSpace: 'nowrap' }}>Response<input type='range' style={{ width: 150 }} min='10' max='100' step='10' value={kb} onChange={e => setKb(Number(e.target.value))}/><span style={{ minWidth: 48 }}>{kb} KB</span></label>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
<button type='button' aria-pressed={!warm} style={btn(!warm)} onClick={() => setWarm(false)}>New connection</button>
<button type='button' aria-pressed={warm} style={btn(warm)} onClick={() => setWarm(true)}>Warm connection</button>
</div>
</div>
</div>
</div>;
};
