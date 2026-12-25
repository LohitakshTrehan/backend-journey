const SIZE = 10;
const full = kind => ({ slots: Array.from({ length: SIZE }, () => kind), line: [] });
const put = (slots, i, v) => slots.map((s, j) => j === i ? v : s);
const borrow = (state, kind) => { const k = state.slots.indexOf('idle'), i = k < 0 ? state.slots.indexOf('closed') : k; return i < 0 ? { ...state, line: [...state.line, kind] } : { ...state, slots: put(state.slots, i, kind) }; };
const tick = state => { let next = { slots: state.slots.map(s => s === 'query' ? 'idle' : s === 'fails' ? 'closed' : s), line: [] }; state.line.forEach(kind => { next = borrow(next, kind); }); return next; };
export default () => {
const [state, setState] = useState(() => borrow(full('kept'), 'query'));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const { slots, line } = state, waiting = line.length, count = k => slots.filter(s => s === k).length;
const lent = count('query') + count('kept') + count('fails');
const X = i => 24 + i * 72;
const look = s => s === 'query' ? { fill: accent, o: 0.16, stroke: accent, w: 2, dash: 'none' } : s === 'kept' || s === 'fails' ? { fill: bad, o: 0.12, stroke: bad, w: 2, dash: 'none' } : s === 'closed' ? { fill: 'none', o: 1, stroke: edge, w: 1.25, dash: '4 4' } : { fill: 'none', o: 1, stroke: edge, w: 1.25, dash: 'none' };
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
const shown = Math.min(waiting, 8);
return <div>
<svg viewBox='0 0 760 250' role='img' aria-label='A connection nobody gives back stays lent out; ten of them, and every query waits' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A connection nobody gives back stays lent out; ten of them, and every query waits</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The pool holds at most 10 connections. Each one is a process inside Postgres.</text>
<g data-claude-anchor='pool'>{slots.map((s, i) => { const l = look(s); return <g key={i}><rect x={X(i)} y='74' width='64' height='56' rx='8' fill={l.fill} fillOpacity={l.o} stroke={l.stroke} strokeWidth={l.w} strokeDasharray={l.dash}/><text x={X(i) + 32} y={s === 'kept' ? 98 : 107} textAnchor='middle' fontSize='12' fontWeight={s === 'idle' || s === 'closed' ? 400 : 600} fill={s === 'idle' || s === 'closed' ? quiet : ink}>{s === 'kept' ? 'never' : s}</text>{s === 'kept' && <text x={X(i) + 32} y='114' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>returned</text>}</g>; })}</g>
<g data-claude-anchor='queue'><text data-claude-text-id='queue' x='24' y='170' fontWeight='600' fill={ink}>Waiting for a connection</text>
{waiting === 0 && <text data-claude-text-id='queue-none' x='24' y='206' fill={quiet}>nobody</text>}
{Array.from({ length: shown }, (_, i) => <g key={i}><rect x={X(i)} y='184' width='64' height='34' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={X(i) + 32} y='205' textAnchor='middle' fontSize='12' fill={ink}>query</text></g>)}
{waiting > shown && <text x={X(8)} y='206' fill={ink}>{`and ${waiting - shown} more`}</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${lent} of ${SIZE} lent out, ${waiting} waiting`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={btn} onClick={() => setState(s => borrow(s, 'query'))}>Run a query</button>
<button type='button' style={btn} onClick={() => setState(s => borrow(s, 'kept'))}>Forget to release</button>
<button type='button' style={btn} onClick={() => setState(s => borrow(s, 'fails'))}>Run one that fails</button>
<button type='button' style={{ ...btn, marginLeft: 12 }} onClick={() => setState(s => tick(s))}>Let the queries end</button>
<button type='button' style={btn} onClick={() => setState(full('idle'))}>Reset</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{count('kept') === SIZE && waiting > 0 && <span data-claude-text-id='say-stuck'>All ten are out for good, so every query from now on waits. Nothing throws: requests just hang.</span>}
{count('kept') === SIZE && waiting === 0 && <span data-claude-text-id='say-last'>All ten are out for good. Run one more query.</span>}
{count('kept') < SIZE && waiting > 0 && <span data-claude-text-id='say-wait'>All ten are lent out. When one comes back, the first in line gets it. If it came back with an error, the pool closes it and opens a new one for them.</span>}
{count('kept') < SIZE && waiting === 0 && count('closed') > 0 && <span data-claude-text-id='say-closed'>Given back with its error, a connection is closed, not lent out again. The pool opens a new one only when a query needs it and no other is free.</span>}
{count('kept') === 0 && waiting === 0 && count('closed') === 0 && <span data-claude-text-id='say-fine'>Each query borrows a connection and gives it back when it ends. A real pool opens each one when it's first needed.</span>}
{count('kept') > 0 && count('kept') < SIZE && waiting === 0 && count('closed') === 0 && <span data-claude-text-id='say-kept'>A forgotten connection stays out after its query ends. The pool can't tell it from a slow one, so it never takes it back.</span>}
</div>
</div>
</div>;
};
