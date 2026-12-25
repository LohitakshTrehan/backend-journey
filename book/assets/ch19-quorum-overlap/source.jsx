const COUNT = 5;
const replicas = (w, r) => Array.from({ length: COUNT }, (_, i) => ({ i, fresh: i >= COUNT - w, asked: i < r }));
const shared = (w, r) => replicas(w, r).filter(p => p.fresh && p.asked).length;
const nodes = k => k === 1 ? '1 replica' : `${k} replicas`;
const spare = (w, r) => w === COUNT && r === COUNT ? 'Writes and reads both need every replica up.' : `Writes ${w === COUNT ? 'need every replica up' : `go on with ${nodes(COUNT - w)} down`}, and reads ${r === COUNT ? 'need every one up' : `${w === COUNT ? 'go on ' : ''}with ${COUNT - r} down`}.`;
export default () => {
const [w, setW] = useState(3);
const [r, setR] = useState(3);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = i => 24 + i * 146, W = 128, meet = shared(w, r), ok = w + r > COUNT;
const look = p => p.asked && p.fresh ? { fill: accent, fillOpacity: 0.12, stroke: accent, strokeWidth: 2 } : p.asked && !ok ? { fill: bad, fillOpacity: 0.12, stroke: bad, strokeWidth: 2 } : { fill: p.asked ? tint : 'none', stroke: edge, strokeWidth: 1.25 };
const slider = (label, value, set) => <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{label}<input type='range' min='1' max='5' step='1' value={value} onChange={e => set(Number(e.target.value))} style={{ width: 160 }}/></label>, sliderCopy2_ = (label, value, set) => <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{label}<input type='range' min='1' max='5' step='1' value={value} onChange={e => set(Number(e.target.value))} style={{ width: 160 }}/></label>;
return <div>
<svg viewBox='0 0 760 236' role='img' aria-label='With w + r &gt; n, even the unluckiest read meets the new value' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>With w + r &gt; n, even the unluckiest read meets the new value</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Five replicas, so n = 5. This read starts with the replicas the write missed.</text>
<g data-claude-anchor='write'><text x='736' y='84' textAnchor='end' fontWeight='600' fill={ink}>{w === 1 ? 'w = 1: the write reached this one' : `w = ${w}: the write reached these`}</text><path d={`M${X(COUNT - w)} 102v-8H736v8`} fill='none' stroke={ink} strokeWidth='1.5'/></g>
<g data-claude-anchor='replicas'>{replicas(w, r).map(p => <g key={p.i}><rect x={X(p.i)} y='110' width={W} height='56' rx='8'  fill={look(p).fill} fillOpacity={look(p).fillOpacity} stroke={look(p).stroke} strokeWidth={look(p).strokeWidth} /><text x={X(p.i) + W / 2} y='133' textAnchor='middle' fontWeight={p.fresh ? 600 : 400} fill={ink}>{p.fresh ? 'new value' : 'old value'}</text><text x={X(p.i) + W / 2} y='152' textAnchor='middle' fontSize='12' fill={p.asked ? ink : quiet}>{p.asked ? 'asked' : 'not asked'}</text></g>)}</g>
<g data-claude-anchor='read'><path d={`M24 174v8H${X(r - 1) + W}v-8`} fill='none' stroke={ink} strokeWidth='1.5'/><text x='24' y='202' fontWeight='600' fill={ink}>{r === 1 ? 'r = 1: the read asks this one' : `r = ${r}: the read asks these`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{ok ? `${w} + ${r} > ${COUNT}: every read meets the new value, in at least ${nodes(meet)}` : `${w} + ${r} isn't more than ${COUNT}: a read can miss the write`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 28px' }}>{slider(`w = ${w}`, w, setW)}{sliderCopy2_(`r = ${r}`, r, setR)}</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
<span>{spare(w, r)}</span>{' '}
{!ok && <span data-claude-text-id='say-miss'>A luckier read, sent to a different set of replicas, would have found the new value.</span>}
{ok && r > meet && <span data-claude-text-id='say-both'>Not every answer is new, so each value carries a version, and the reader keeps the newest.</span>}
{ok && r === meet && <span data-claude-text-id='say-all'>Every replica has the new value, so any answer will do.</span>}
</div>
</div>
</div>;
};
