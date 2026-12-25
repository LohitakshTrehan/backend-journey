const SHOW = 14;
const begin = () => ({ log: ['note', 'note', 'other', 'other', 'other', 'other', 'other', 'other'], mark: 2, on: true, last: 'begin' });
const step = (s, act) => {
if (act === 'stop') return { ...s, on: false, last: 'stop' };
if (act === 'start') return { ...s, on: true, mark: Math.max(s.mark, s.log.lastIndexOf('note') + 1), last: s.log.slice(s.mark).includes('note') ? 'caught-up' : 'nothing-new' };
const log = [...s.log, act];
return { ...s, log, mark: s.on && act !== 'other' ? log.length : s.mark, last: act };
};
const kept = s => s.log.length - s.mark;
const waiting = s => s.log.slice(s.mark).filter(p => p === 'note').length;
export default () => {
const [s, setS] = useState(begin);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const from = Math.max(0, s.log.length - SHOW), X = i => 27 + (i - from) * 50.7, n = kept(s), full = n >= SHOW, at = X(s.mark) - 1.35, near = s.mark - from < 2, sent = s.log.slice(0, s.mark).filter(p => p === 'note').length;
const filled = full && (s.last === 'note' || s.last === 'other');
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const act = name => setS(old => step(old, name));
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='A relay with nothing to send can still make Postgres keep its log' fontSize='13'>
<defs><marker id='slot-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A relay with nothing to send can still make Postgres keep its log</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The relay confirms only the commits it's sent. The log right of the bookmark is kept for it; the faint pieces can go.</text>
<g data-claude-anchor='log'>{s.log.map((p, i) => i < from ? null : <g key={i} opacity={i < s.mark ? 0.4 : 1}><rect x={X(i)} y='118' width='48' height='48' rx='6' fill={p === 'note' ? accent : p === 'other' ? tint : 'none'} fillOpacity={p === 'note' ? 0.16 : 1} stroke={p === 'note' ? accent : p === 'other' ? edge : ink} strokeWidth={p === 'other' ? 1.25 : 2}/><text x={X(i) + 24} y={p === 'beat' ? 139 : 146} textAnchor='middle' fontSize='12' fontWeight={p === 'note' ? 600 : 400} fill={ink}>{p === 'beat' ? 'heart' : p}</text>{p === 'beat' && <text x={X(i) + 24} y='154' textAnchor='middle' fontSize='12' fill={ink}>{p}</text>}{i < s.mark && p !== 'other' && <path d={`M${X(i) + 24} 168V206`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#slot-arrow)'/>}</g>)}</g>
<g data-claude-anchor='bookmark'><path d={`M${at} 82V174`} fill='none' stroke={ink} strokeWidth='2.5'/><text data-claude-text-id='mark' x={near ? at + 8 : at - 8} y='92' textAnchor={near ? 'start' : 'end'} fontWeight='600' fill={ink}>bookmark</text>
{n > 0 && <path d={`M${at + 5} 112v-8H${X(s.log.length) - 2.7}v8`} fill='none' stroke={quiet} strokeWidth='1.5'/>}{n > 0 && <text data-claude-text-id='kept' x={(at + X(s.log.length)) / 2 + 1} y='96' textAnchor='middle' fill={ink}>kept</text>}</g>
<g data-claude-anchor='relay'><rect x='24' y='208' width='712' height='54' rx='8' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray={s.on ? 'none' : '4 4'}/><text x='38' y='230' fontWeight='600' fill={ink}>{s.on ? 'The relay is running' : 'The relay is stopped'}</text><text x='38' y='249' fontSize='12' fill={ink}>{`${sent} events published`}</text><text data-claude-text-id='gets' x='722' y='230' textAnchor='end' fontSize='12' fill={quiet}>Postgres sends it only two kinds of write:</text><text data-claude-text-id='gets-2' x='722' y='249' textAnchor='end' fontSize='12' fill={quiet}>a note's outbox row, and its own heartbeat</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Kept for the relay: ${n} ${n === 1 ? 'piece' : 'pieces'} of log. Events waiting: ${waiting(s)}.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={full && !s.on} style={btn(full && !s.on)} onClick={() => act('note')}>Write a note</button>
<button type='button' disabled={full} style={btn(full)} onClick={() => act('other')}>Other tables write</button>
<button type='button' disabled={!s.on} style={btn(!s.on)} onClick={() => act('beat')}>Heartbeat</button>
<button type='button' style={btn(false)} onClick={() => act(s.on ? 'stop' : 'start')}>{s.on ? 'Stop the relay' : 'Start the relay'}</button>
<button type='button' disabled={s.last === 'begin'} style={btn(s.last === 'begin')} onClick={() => setS(begin())}>Reset</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{filled && <span data-claude-text-id='say-full'>That's all this strip can hold. On a server, it's the disk that fills.</span>}
{s.last === 'begin' && <span data-claude-text-id='say-begin'>Six writes to other tables came after the last note. Postgres sent the relay none of them, and this relay confirms only the commits it's sent, so the bookmark stayed.</span>}
{!filled && s.last === 'other' && s.on && <span data-claude-text-id='say-other'>This write isn't sent to the relay, and this relay confirms only the commits it's sent, so the bookmark stays.</span>}
{!filled && s.last === 'other' && !s.on && <span data-claude-text-id='say-other-off'>Nobody is reading, so everything since the bookmark is kept, whichever table it's about.</span>}
{s.last === 'note' && s.on && <span data-claude-text-id='say-note'>The relay published the event and acknowledged it. The bookmark is now past it, and past everything before it.</span>}
{!filled && s.last === 'note' && !s.on && <span data-claude-text-id='say-note-off'>The event is safe in the log, waiting for the relay to come back.</span>}
{s.last === 'beat' && <span data-claude-text-id='say-beat'>The relay wrote a tiny message to the log. It came back through the slot with nothing to publish, and acknowledging it moved the bookmark.</span>}
{s.last === 'stop' && <span data-claude-text-id='say-stop'>From here on, nothing moves the bookmark, not even a note. The heartbeat stops too, because the relay writes it.</span>}
{s.last === 'caught-up' && <span data-claude-text-id='say-caught'>Postgres sent what the relay had missed. The bookmark moved to the end of the last event, and no further.</span>}
{s.last === 'nothing-new' && <span data-claude-text-id='say-nothing'>There was nothing to send, so the bookmark is where it was. A note or a heartbeat will move it.</span>}
</div>
</div>
</div>;
};
