const SLOTS = 3, LINE = 8;
const empty = { next: 1, inside: [], waiting: [], refused: [], left: [], done: [], last: 'none', who: [] };
const arrive = s => s.inside.length < SLOTS ? { ...s, next: s.next + 1, inside: [...s.inside, s.next], last: 'in', who: [s.next] } : { ...s, next: s.next + 1, waiting: [...s.waiting, s.next], last: 'wait', who: [s.next] };
const finish = s => ({ ...s, inside: [...s.inside.slice(1), ...s.waiting.slice(0, 1)], waiting: s.waiting.slice(1), done: [...s.done, s.inside.at(0)], last: s.waiting.length > 0 ? 'swap' : 'free', who: [s.inside.at(0), s.waiting.at(0)] });
const pass = s => ({ ...s, waiting: [], refused: [...s.refused, ...s.waiting], last: 'refused', who: s.waiting });
const hangUp = s => ({ ...s, waiting: s.waiting.slice(1), left: [...s.left, s.waiting.at(0)], last: 'left', who: [s.waiting.at(0)] });
const opening = () => arrive(pass(arrive(finish(arrive(arrive(arrive(arrive(empty))))))));
const names = list => list.length === 0 ? 'none' : `${list.length > 3 ? '… ' : ''}${list.slice(-3).join(', ')}`;
export default () => {
const [s, setS] = useState(opening);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const idle = s.waiting.length === 0, full = s.inside.length === SLOTS, crowd = s.waiting.length === LINE;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const area = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>;
const arrow = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#slots-arrow)'/>;
const who = s.who.at(0);
return <div>
<svg viewBox='0 0 760 324' role='img' aria-label='The buffer is the limit: once it is full, the next request can only wait' fontSize='13'>
<defs><marker id='slots-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The buffer is the limit: once it's full, the next request can only wait</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A limit of 3, so a channel with a buffer of 3. Each number is a request.</text>
<g data-claude-anchor='waiting'><text data-claude-text-id='waiting-head' x='24' y='88' fontWeight='600' fill={ink}>Waiting to send</text>{area(24, 100, 232, 100)}
{idle && <text data-claude-text-id='waiting-none' x='140' y='154' textAnchor='middle' fill={quiet}>nobody</text>}
{s.waiting.map((n, i) => { const x = 35 + (i % 4) * 54, y = 109 + Math.floor(i / 4) * 44; return <g key={n}><rect x={x} y={y} width='48' height='36' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={x + 24} y={y + 23} textAnchor='middle' fill={ink}>{n}</text></g>; })}</g>
<g data-claude-anchor='channel'><text data-claude-text-id='channel-head' x='306' y='88' fontWeight='600' fill={ink}>The channel: 3 slots</text>{area(306, 100, 232, 100)}
{[0, 1, 2].map(i => { const n = s.inside.at(i), used = i < s.inside.length, x = 318 + i * 72; return <g key={i}><rect x={x} y='118' width='64' height='64' rx='8' fill={used ? accent : 'none'} fillOpacity='0.14' stroke={used ? accent : edge} strokeWidth={used ? 2 : 1.25} strokeDasharray={used ? 'none' : '4 4'}/><text x={x + 32} y='155' textAnchor='middle' fontWeight={used ? 600 : 400} fill={used ? ink : quiet}>{used ? n : 'free'}</text></g>; })}</g>
<g data-claude-anchor='finished'><text data-claude-text-id='done-head' x='588' y='88' fontWeight='600' fill={ink}>Finished</text>{area(588, 100, 148, 100)}<text x='662' y='154' textAnchor='middle' fill={s.done.length > 0 ? ink : quiet}>{names(s.done)}</text></g>
<g data-claude-anchor='refused'><rect x='24' y='244' width='110' height='56' rx='8' fill={s.refused.length > 0 ? bad : 'none'} fillOpacity='0.12' stroke={s.refused.length > 0 ? bad : edge} strokeWidth='1.25'/><text data-claude-text-id='refused-head' x='79' y='267' textAnchor='middle' fontWeight='600' fill={ink}>503</text><text x='79' y='287' textAnchor='middle' fontSize='12' fill={s.refused.length > 0 ? ink : quiet}>{names(s.refused)}</text></g>
<g data-claude-anchor='left'>{area(146, 244, 110, 56)}<text data-claude-text-id='left-head' x='201' y='267' textAnchor='middle' fontWeight='600' fill={ink}>gone</text><text x='201' y='287' textAnchor='middle' fontSize='12' fill={s.left.length > 0 ? ink : quiet}>{names(s.left)}</text></g>
<g data-claude-anchor='arrows'>{arrow('M256 150H304')}{arrow('M538 150H586')}{arrow('M79 200V242')}{arrow('M201 200V242')}<text data-claude-text-id='send' x='280' y='140' textAnchor='middle' fontSize='12' fill={quiet}>send</text><text data-claude-text-id='receive' x='562' y='140' textAnchor='middle' fontSize='12' fill={quiet}>receive</text><text data-claude-text-id='after-100' x='87' y='225' fontSize='12' fill={quiet}>100 ms</text><text data-claude-text-id='hangs-up' x='209' y='225' fontSize='12' fill={quiet}>hangs up</text></g>
<g data-claude-anchor='note'><text data-claude-text-id='note-1' x='306' y='267' fill={ink}>The messages are empty: each one only fills a slot.</text><text data-claude-text-id='note-2' x='306' y='287' fill={ink}>How many are in the channel is all that counts.</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${s.inside.length} in flight, ${s.waiting.length} waiting, ${s.refused.length} refused`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={crowd} style={btn(crowd)} onClick={() => setS(arrive)}>One arrives</button>
<button type='button' disabled={s.inside.length === 0} style={btn(s.inside.length === 0)} onClick={() => setS(finish)}>One finishes</button>
<button type='button' disabled={idle} style={btn(idle)} onClick={() => setS(pass)}>100 ms pass</button>
<button type='button' disabled={idle} style={btn(idle)} onClick={() => setS(hangUp)}>One hangs up</button>
<button type='button' disabled={s.next === 1} style={btn(s.next === 1)} onClick={() => setS(empty)}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'none' && <span data-claude-text-id='say-none'>Three slots, all free. Let some requests arrive.</span>}
{s.last === 'in' && <span>{`Request ${who} found a free slot, so its send went through at once.${full ? ' The channel is full now.' : ''}`}</span>}
{s.last === 'wait' && <span>{`The channel is full, so request ${who}'s send can't go through yet. It waits, for 100 ms at most.`}</span>}
{s.last === 'swap' && <span>{`Request ${who} finished, and its receive took one message out. Request ${s.who.at(1)}, first in line, got the slot.`}</span>}
{s.last === 'free' && <span>{`Request ${who} finished, and its receive took one message out. That slot is free now.`}</span>}
{s.last === 'refused' && <span>{`Nobody finished for 100 ms, so request${s.who.length > 1 ? `s ${s.who.slice(0, -1).join(', ')} and ${s.who.at(-1)}` : ` ${s.who.at(0)}`} got a 503 with Retry-After: 1.`}</span>}
{s.last === 'left' && <span>{`Request ${who}'s client gave up while it waited, so the request left the line without a slot.`}</span>}
</div>
</div>
</div>;
};
