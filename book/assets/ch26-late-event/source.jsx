const EVENTS = [{ id: 1, type: 'created', tags: ['travel'] }, { id: 2, type: 'updated', tags: ['travel', 'family'] }, { id: 3, type: 'updated', tags: ['family'] }];
const MOST = 7;
const replay = ids => ids.reduce((s, id) => { if (s.history.includes(id)) return { ...s, outcomes: [...s.outcomes, 'duplicate'] }; const history = [...s.history, id].sort((a, b) => a - b); return s.last > id ? { ...s, history, outcomes: [...s.outcomes, 'stale'] } : { history, last: id, tags: EVENTS.find(e => e.id === id).tags, outcomes: [...s.outcomes, 'applied'] }; }, { history: [], last: 0, tags: [], outcomes: [] });
const counts = tags => [...tags].sort().map(t => `${t} 1`).join(', ');
const result = ids => { const s = replay(ids), id = ids.at(-1), how = s.outcomes.at(-1); return ids.length === 0 ? 'Nothing has arrived yet' : how === 'duplicate' ? `Event ${id} again: a duplicate, so nothing changed` : how === 'stale' ? `Event ${id} came late: it joined the history, and the tags stayed event ${s.last}'s` : `Event ${id} applied: it joined the history, and the tags are now its own`; };
export default () => {
const [ids, setIds] = useState([1, 3, 2]);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const s = replay(ids), how = s.outcomes.at(-1), full = ids.length === MOST;
const box = (x, y, w, h, on, dash) => <rect x={x} y={y} width={w} height={h} rx='8' fill={on ? accent : 'none'} fillOpacity='0.12' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25} strokeDasharray={dash ? '4 4' : 'none'}/>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 374' role='img' aria-label='However the events arrive, the history and the tags come out right' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>However the events arrive, the history and the tags come out right</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Three events of one note. Blue: the last one to arrive, and what it changed.</text>
<g data-claude-anchor='events'><text data-claude-text-id='h-events' x='24' y='84' fontWeight='600' fill={ink}>The events, in the order they happened</text>{EVENTS.map((e, i) => <g key={e.id}><rect x={24 + i * 242} y='94' width='228' height='48' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={38 + i * 242} y='114' fontWeight='600' fill={ink}>{`Event ${e.id}: ${e.type}`}</text><text x={38 + i * 242} y='132' fontSize='12' fill={ink}>{`tags: ${e.tags.join(', ')}`}</text></g>)}</g>
<g data-claude-anchor='arrivals'><text data-claude-text-id='h-arrivals' x='24' y='174' fontWeight='600' fill={ink}>How they arrived, and what the service did</text>{ids.length === 0 && <text data-claude-text-id='no-arrivals' x='24' y='212' fill={quiet}>nothing yet</text>}{ids.map((id, i) => <g key={i}>{box(24 + i * 103, 184, 94, 46, i === ids.length - 1, false)}<text x={71 + i * 103} y='203' textAnchor='middle' fontWeight='600' fill={ink}>{`event ${id}`}</text><text x={71 + i * 103} y='221' textAnchor='middle' fontSize='12' fill={ink}>{s.outcomes.at(i)}</text></g>)}</g>
<g data-claude-anchor='history'><text data-claude-text-id='h-history' x='24' y='262' fontWeight='600' fill={ink}>The history: every version</text>{EVENTS.map((e, i) => { const has = s.history.includes(e.id), on = has && how !== 'duplicate' && ids.at(-1) === e.id; return <g key={e.id}>{box(24 + i * 113, 272, 104, 78, on, !has)}<text x={76 + i * 113} y={has ? 306 : 316} textAnchor='middle' fontWeight={has ? 600 : 400} fill={has ? ink : quiet}>{has ? `version ${e.id}` : 'not here'}</text>{has && <text x={76 + i * 113} y='326' textAnchor='middle' fontSize='12' fill={ink}>{e.tags.join(', ')}</text>}</g>; })}</g>
<g data-claude-anchor='current'><text data-claude-text-id='h-current' x='388' y='262' fontWeight='600' fill={ink}>The note now: the newest event so far</text>{box(388, 272, 348, 78, how === 'applied', false)}<text data-claude-text-id='k-last' x='402' y='295' fill={quiet}>Last event applied</text><text x='540' y='295' fontWeight='600' fill={ink}>{s.last === 0 ? 'none' : `${s.last}`}</text><text data-claude-text-id='k-tags' x='402' y='316' fill={quiet}>Current tags</text><text x='540' y='316' fontWeight='600' fill={ink}>{s.tags.length === 0 ? 'none' : s.tags.join(', ')}</text><text data-claude-text-id='k-counts' x='402' y='337' fill={quiet}>Owner's tag counts</text><text x='540' y='337' fontWeight='600' fill={ink}>{s.tags.length === 0 ? 'none' : counts(s.tags)}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(ids)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={full} style={btn(full)} onClick={() => setIds(a => [...a, 1])}>Deliver 1</button>
<button type='button' disabled={full} style={btn(full)} onClick={() => setIds(a => [...a, 2])}>Deliver 2</button>
<button type='button' disabled={full} style={btn(full)} onClick={() => setIds(a => [...a, 3])}>Deliver 3</button>
<button type='button' disabled={ids.length === 0} style={btn(ids.length === 0)} onClick={() => setIds([])}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{ids.length === 0 && <span data-claude-text-id='say-none'>Nothing is stored. Any of the three can come first.</span>}
{how === 'applied' && <span data-claude-text-id='say-applied'>Its id is new to the history, and no event with a higher id has been applied. The history and the current tags changed together, in one transaction.</span>}
{how === 'stale' && <span data-claude-text-id='say-stale'>Its id is new to the history, so the history keeps it. But an event with a higher id was applied before it, so the current tags stay.</span>}
{how === 'duplicate' && <span data-claude-text-id='say-duplicate'>The history already has this id, so the insert adds nothing, and the service stops there.</span>}
{full && <span data-claude-text-id='say-full'> The row is full: start again to try another order.</span>}
</div>
</div>
</div>;
};
