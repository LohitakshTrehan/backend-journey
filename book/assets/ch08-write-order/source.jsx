const ORDERS = [
{ id: 'first', button: 'Delete, then save', who: ['A writer', 'A reader'], redis: 1, steps: [{ at: 0, op: 'del', say: 'deletes the key' }, { at: 1, op: 'load', say: 'misses, and reads v1' }, { at: 1, op: 'store', say: 'stores v1 in Redis' }, { at: 0, op: 'save', v: 2, say: 'saves v2 in Postgres' }] },
{ id: 'over', button: 'Save, then overwrite', who: ['Writer A', 'Writer B'], redis: 1, steps: [{ at: 0, op: 'save', v: 2, say: 'saves v2 in Postgres' }, { at: 1, op: 'save', v: 3, say: 'saves v3 in Postgres' }, { at: 1, op: 'set', v: 3, say: 'puts v3 in Redis' }, { at: 0, op: 'set', v: 2, say: 'puts v2 in Redis' }] },
{ id: 'del', button: 'Save, then delete', who: ['Writer A', 'Writer B'], redis: 1, steps: [{ at: 0, op: 'save', v: 2, say: 'saves v2 in Postgres' }, { at: 1, op: 'save', v: 3, say: 'saves v3 in Postgres' }, { at: 1, op: 'del', say: 'deletes the key' }, { at: 0, op: 'del', say: 'deletes the key' }, { at: 2, op: 'read', say: 'The next read misses, loads v3 and stores it' }] },
{ id: 'rare', button: 'The rare race', who: ['A reader', 'A writer'], redis: 0, steps: [{ at: 0, op: 'load', say: 'misses, and reads v1' }, { at: 1, op: 'save', v: 2, say: 'saves v2 in Postgres' }, { at: 1, op: 'del', say: 'deletes the key' }, { at: 0, op: 'store', say: 'stores v1 in Redis' }] }];
const play = order => { let now = { pg: 1, redis: order.redis, held: 0 }; return [now, ...order.steps.map(s => { now = s.op === 'save' ? { ...now, pg: s.v } : s.op === 'set' ? { ...now, redis: s.v } : s.op === 'del' ? { ...now, redis: 0 } : s.op === 'load' ? { ...now, held: now.pg } : s.op === 'store' ? { ...now, redis: now.held } : { ...now, redis: now.pg }; return now; })]; };
export default () => {
const [id, setId] = useState('over');
const [step, setStep] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const order = ORDERS.find(o => o.id === id), hist = play(order), last = order.steps.length, now = hist.at(step), done = step === last, stale = now.redis !== 0 && now.redis !== now.pg;
const y0 = 98, rh = 44, name = v => v === 0 ? 'empty' : `v${v}`;
const cell = (x, y, v, changed, wrong) => <g><rect x={x} y={y} width='100' height='34' rx='8' fill={wrong ? bad : changed ? accent : 'none'} fillOpacity='0.14' stroke={wrong ? bad : changed ? accent : edge} strokeWidth={wrong || changed ? 2 : 1.25}/><text x={x + 50} y={y + 22} textAnchor='middle' fontWeight={changed || wrong ? 600 : 400} fill={v === 0 ? quiet : ink}>{name(v)}</text></g>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 370' role='img' aria-label='The order of a write decides whether the cache ends up right' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The order of a write decides whether the cache ends up right</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two requests for one note at the same time, step by step. v1 is the note as it was.</text>
<text x='48' y='84' fontWeight='600' fill={ink}>{order.who.at(0)}</text><text x='264' y='84' fontWeight='600' fill={ink}>{order.who.at(1)}</text><text data-claude-text-id='pg' x='562' y='84' textAnchor='middle' fontWeight='600' fill={ink}>Postgres</text><text data-claude-text-id='redis' x='686' y='84' textAnchor='middle' fontWeight='600' fill={ink}>Redis</text>
<g data-claude-anchor='start'><text data-claude-text-id='start' x='48' y={y0 + 22} fill={quiet}>at the start</text>{cell(512, y0, 1, false, false)}{cell(636, y0, order.redis, false, false)}</g>
<g data-claude-anchor='steps'>{order.steps.map((s, i) => { const y = y0 + (i + 1) * rh, a = hist.at(i), b = hist.at(i + 1), shown = step > i, end = i + 1 === last; return <g key={`${id}${i}`} opacity={shown ? 1 : 0.25}><text x='24' y={y + 22} fontSize='12' fill={quiet}>{i + 1}</text><rect x={s.at === 1 ? 264 : 48} y={y} width={s.at === 2 ? 416 : 200} height='34' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={s.at === 1 ? 278 : 62} y={y + 22} fill={ink}>{s.say}</text>{cell(512, y, b.pg, a.pg !== b.pg, false)}{cell(636, y, b.redis, a.redis !== b.redis, end && b.redis !== 0 && b.redis !== b.pg)}</g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step === 0 ? 'At the start' : `After step ${step}`}: Postgres ${name(now.pg)}, Redis ${name(now.redis)}${done ? stale ? '. Wrong until the TTL ends or the next write' : '. They agree' : ''}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{ORDERS.map(o => <button key={o.id} type='button' aria-pressed={o.id === id} style={btn(o.id === id)} onClick={() => { setId(o.id); setStep(o.steps.length); }}>{o.button}</button>)}
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: done ? 0.45 : 1 }} disabled={done} onClick={() => setStep(s => Math.min(last, s + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'first' && <span data-claude-text-id='say-first'>The reader slips in between the writer's two steps, and puts the old note back after the delete, so it stays.</span>}
{id === 'over' && <span data-claude-text-id='say-over'>Writer A saves first but writes to Redis last, so the two stores take the writes in different orders.</span>}
{id === 'del' && <span data-claude-text-id='say-del'>Two deletes give the same result in either order, and the next read loads whatever Postgres holds.</span>}
{id === 'rare' && <span data-claude-text-id='say-rare'>This needs a read slow enough to straddle a whole write, so it's rare. Even saving first and then deleting can lose to it.</span>}
</div>
</div>
</div>;
};
