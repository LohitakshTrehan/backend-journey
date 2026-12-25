const CAP = 4;
const first = () => ({ head: 6, tail: 9, did: '', slot: 0, message: 0, refused: 0 });
const offer = s => s.tail - s.head === CAP ? { ...s, did: 'full', refused: s.did === 'full' ? s.refused + 1 : 1 } : { ...s, tail: s.tail + 1, did: 'offer', slot: s.tail & (CAP - 1), message: s.tail, refused: 0 };
const poll = s => s.head === s.tail ? { ...s, did: 'empty', refused: s.did === 'empty' ? s.refused + 1 : 1 } : { ...s, head: s.head + 1, did: 'poll', slot: s.head & (CAP - 1), message: s.head, refused: 0 };
const inSlot = (s, i) => Array.from({ length: s.tail - s.head }, (_, k) => s.head + k).find(m => (m & (CAP - 1)) === i);
const at = (r, deg) => `${(196 + r * Math.cos(deg * Math.PI / 180)).toFixed(1)} ${(212 + r * Math.sin(deg * Math.PI / 180)).toFixed(1)}`;
const px = (r, deg) => 196 + r * Math.cos(deg * Math.PI / 180);
const py = (r, deg) => 212 + r * Math.sin(deg * Math.PI / 180);
const mid = i => i * 90 - 45;
const sector = i => `M${at(48, mid(i) - 45)}L${at(122, mid(i) - 45)}A122 122 0 0 1 ${at(122, mid(i) + 45)}L${at(48, mid(i) + 45)}A48 48 0 0 0 ${at(48, mid(i) - 45)}Z`;
const times = n => n > 1 ? `, ${n} times in a row` : '';
export default () => {
const [s, setS] = useState(first);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const waiting = s.tail - s.head, next = s.tail & (CAP - 1), oldest = s.head & (CAP - 1), fresh = s.did === '' && s.head === 6 && s.tail === 9;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const pointer = (name, n, deg, hot) => <g><path d={`M${at(150, deg)}L${at(126, deg)}`} fill='none' stroke={hot ? accent : ink} strokeWidth='2' markerEnd={hot ? 'url(#slots-tail)' : 'url(#slots-head)'}/><text x={px(158, deg)} y={py(162, deg) + 5} textAnchor={Math.cos(deg * Math.PI / 180) > 0 ? 'start' : 'end'} fontWeight='600' fill={ink}>{`${name} ${n}`}</text></g>;
return <div>
<svg viewBox='0 0 760 388' role='img' aria-label='The counters only grow; the slots are used again and again' fontSize='13'>
<defs><marker id='slots-tail' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker><marker id='slots-head' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={ink}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The counters only grow; the slots are used again and again</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A ring of four slots, with messages numbered from 0. Both pointers move clockwise, a slot at a time.</text>
<g data-claude-anchor='slots'>{[0, 1, 2, 3].map(i => { const m = inSlot(s, i), held = m !== undefined; return <g key={i}><path d={sector(i)} fill={held ? tint : 'none'} stroke={edge} strokeWidth='1.25'/><text x={px(87, mid(i))} y={py(87, mid(i)) - 5} textAnchor='middle' fontSize='12' fill={quiet}>{`slot ${i}`}</text><text x={px(87, mid(i))} y={py(87, mid(i)) + 14} textAnchor='middle' fontWeight={held ? 600 : 400} fill={held ? ink : quiet}>{held ? `msg ${m}` : 'free'}</text></g>; })}</g>
<g data-claude-anchor='pointers'>{pointer('head', s.head, mid(oldest) - 14, false)}{pointer('tail', s.tail, mid(next) + 14, true)}</g>
<g data-claude-anchor='counters'><text data-claude-text-id='tail-name' x='440' y='122' fontWeight='600' fill={ink}>tail</text><text x='490' y='122' fontWeight='600' fill={ink}>{s.tail}</text><text data-claude-text-id='tail-says' x='440' y='142' fill={quiet}>how many messages were added</text><text data-claude-text-id='head-name' x='440' y='182' fontWeight='600' fill={ink}>head</text><text x='490' y='182' fontWeight='600' fill={ink}>{s.head}</text><text data-claude-text-id='head-says' x='440' y='202' fill={quiet}>how many were taken</text><path d='M440 222H736' stroke={edge} strokeWidth='1.25'/><text x='440' y='250' fontWeight='600' fill={ink}>{`${s.tail} − ${s.head} = ${waiting} waiting`}</text><text x='440' y='270' fill={quiet}>{waiting === 0 ? '0 means empty' : waiting === CAP ? '4, the number of slots, means full' : 'neither empty (0) nor full (4)'}</text><text x='440' y='310' fontWeight='600' fill={ink}>{`${s.tail} % 4 = ${next}`}</text><text x='440' y='330' fill={quiet}>{waiting === CAP ? `the next would go in slot ${next}, still in use` : `the next message goes in slot ${next}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{s.did === 'full' ? `Full: offer returned false${times(s.refused)}` : s.did === 'empty' ? `Empty: poll returned null${times(s.refused)}` : s.did === 'offer' ? `offer put message ${s.message} in slot ${s.slot}` : s.did === 'poll' ? `poll took message ${s.message} from slot ${s.slot}` : 'Nine messages added, six taken, three waiting'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(false)} onClick={() => setS(offer)}>Offer</button>
<button type='button' style={btn(false)} onClick={() => setS(poll)}>Poll</button>
<button type='button' disabled={fresh} style={btn(fresh)} onClick={() => setS(first())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{waiting === 0 && <span data-claude-text-id='say-empty'>Empty: head has caught up with tail, so both point at the same slot. They stand just as they do when the ring is full, but here the counters are equal.</span>}
{waiting === 4 && <span data-claude-text-id='say-full'>Full: tail is a whole turn ahead of head, so both point at the same slot. They stand just as they do when the ring is empty, but here the counters differ by 4.</span>}
{waiting > 0 && waiting < 4 && <span data-claude-text-id='say-some'>head points at the oldest message, the next to be taken. tail points at the next slot to fill. Neither number ever goes back to 0.</span>}
</div>
</div>
</div>;
};
