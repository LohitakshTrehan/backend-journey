const LAG = 1, EARLY = 3.5, LATE = 7.5;
const way = (commit, mark, snapshot) => { const inSnapshot = commit < snapshot, byEvent = commit + LAG > mark; return inSnapshot && byEvent ? 'both' : inSnapshot ? 'snapshot' : byEvent ? 'event' : 'lost'; };
const words = { both: 'kept, by the snapshot and by its event', snapshot: 'kept, by the snapshot', event: 'kept, by its event', lost: 'lost' };
const tell = w => Object.entries(words).find(([k]) => k === w).at(1);
export default () => {
const [commit, setCommit] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const T = t => 184 + t * 32, END = 12;
const first = way(commit, EARLY, LATE), other = way(commit, LATE, EARLY);
const lane = (y, mark, snapshot) => { const w = way(commit, mark, snapshot), lost = w === 'lost', color = lost ? bad : accent, a = commit < snapshot, b = commit + LAG > mark, r1 = y + 36, r2 = y + 88; return <g>
<rect x={T(0)} y={r1} width={T(snapshot) - T(0)} height='26' rx='6' fill={tint}/><rect x={T(0)} y={r1} width={T(END) - T(0)} height='26' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/><path d={`M${T(snapshot)} ${r1 - 4}v34`} stroke={ink} strokeWidth='2'/>
<rect x={T(mark)} y={r2} width={T(END) - T(mark)} height='26' rx='6' fill={tint}/><rect x={T(0)} y={r2} width={T(END) - T(0)} height='26' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/><path d={`M${T(mark)} ${r2 - 4}v34`} stroke={ink} strokeWidth='2'/>
<path d={`M${T(commit)} ${r1 + 13}L${T(commit + LAG)} ${r2 + 13}`} stroke={color} strokeWidth='2'/><circle cx={T(commit)} cy={r1 + 13} r='6.5' fill={a ? color : page} stroke={color} strokeWidth='2.5'/><circle cx={T(commit + LAG)} cy={r2 + 13} r='6.5' fill={b ? color : page} stroke={color} strokeWidth='2.5'/>
<text x='588' y={r1 + 18} fill={ink}>{`in the snapshot: ${a ? 'yes' : 'no'}`}</text><text x='588' y={r2 + 18} fill={ink}>{`by its event: ${b ? 'yes' : 'no'}`}</text>
<rect x='588' y={y - 15} width='60' height='24' rx='8' fill={color} fillOpacity='0.14' stroke={color} strokeWidth='2'/><text x='618' y={y + 2} textAnchor='middle' fontWeight='600' fill={ink}>{lost ? 'lost' : 'kept'}</text>
</g>; };
return <div>
<svg viewBox='0 0 760 424' role='img' aria-label='Snapshot first, and a write can fall between the two' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Snapshot first, and a write can fall between the two</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One write, in two orders of the same reindex. A dot on the grey gets into the new index.</text>
<g data-claude-anchor='mark-first'>{lane(88, EARLY, LATE)}<text data-claude-text-id='order-lab' x='24' y='90' fontWeight='600' fill={ink}>Mark, then snapshot: the lab's order</text><text data-claude-text-id='snapshot-late' x={T(LATE)} y='115' textAnchor='middle' fontSize='12' fill={ink}>snapshot</text><text data-claude-text-id='mark-early' x={T(EARLY)} y='220' textAnchor='middle' fontSize='12' fill={ink}>mark</text><text data-claude-text-id='commits-a' x='24' y='142' fill={ink}>the write commits</text><text data-claude-text-id='applied-a' x='24' y='194' fill={ink}>its event is applied</text></g>
<g data-claude-anchor='snapshot-first'>{lane(256, LATE, EARLY)}<text data-claude-text-id='order-other' x='24' y='258' fontWeight='600' fill={ink}>Snapshot, then mark</text><text data-claude-text-id='snapshot-early' x={T(EARLY)} y='283' textAnchor='middle' fontSize='12' fill={ink}>snapshot</text><text data-claude-text-id='mark-late' x={T(LATE)} y='388' textAnchor='middle' fontSize='12' fill={ink}>mark</text><text data-claude-text-id='commits-b' x='24' y='310' fill={ink}>the write commits</text><text data-claude-text-id='applied-b' x='24' y='362' fill={ink}>its event is applied</text></g>
<text data-claude-text-id='time' x='184' y='408' fontSize='12' fill={quiet}>Time runs to the right. Only the order matters, not the distances.</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{`Mark first: ${tell(first)}`}</div>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Snapshot first: ${tell(other)}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}><span data-claude-text-id='slider'>When the write commits</span><input type='range' min='1' max='10' step='1' value={commit} onChange={e => setCommit(Number(e.target.value))} style={{ width: 240 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{other === 'lost' && <span data-claude-text-id='say-lost'>With the snapshot first, this write commits too late to be in it, and its event is applied before generation 2 is marked, so only the old index gets it, and the swap retires that one.</span>}
{other !== 'lost' && first === 'both' && <span data-claude-text-id='say-both'>With the mark first, this write gets in twice, with the same version, so whichever copy comes second changes nothing. The other order happens to work too, this time.</span>}
{first === 'snapshot' && <span data-claude-text-id='say-snapshot'>A write this early is in the snapshot, whichever comes first.</span>}
{first === 'event' && <span data-claude-text-id='say-event'>A write this late misses the snapshot, but by the time its event is applied, generation 2 gets every event.</span>}
</div>
</div>
</div>;
};
