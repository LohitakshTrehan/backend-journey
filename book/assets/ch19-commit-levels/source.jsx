const LEVELS = ['off', 'local', 'remote_write', 'on', 'remote_apply'];
const flagAt = (level, standby) => { const i = LEVELS.indexOf(level); return standby ? i : Math.min(i, 1); };
const namesAt = (stop, standby) => { const names = LEVELS.filter(l => flagAt(l, standby) === stop); return names.length > 2 ? [names.slice(0, 2).join(', ') + ',', names.slice(2).join(', ')] : [names.join(', ')]; };
const stopX = i => i < 2 ? 38 + i * 134 : 338 + (i - 2) * 135;
export default () => {
const [level, setLevel] = useState('on');
const [standby, setStandby] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const at = flagAt(level, standby), W = 114, mid = i => stopX(i) + W / 2;
const stop = i => <g key={i}><rect x={stopX(i)} y='106' width={W} height='52' rx='8' fill={i <= at ? accent : 'none'} fillOpacity='0.12' stroke={i <= at ? accent : edge} strokeWidth={i <= at ? 2 : 1.25} strokeDasharray={i <= at ? 'none' : '4 4'}/>{namesAt(i, standby).map((t, k) => <text key={k} x={mid(i)} y={180 + k * 16} textAnchor='middle' fontSize='12' fontWeight={i === at ? 600 : 400} fill={i === at ? ink : quiet}>{t}</text>)}</g>;
const hop = i => <path key={i} d={`M${stopX(i) + W} 132H${stopX(i + 1) - 2}`} fill='none' stroke={line} strokeWidth='1.5' strokeDasharray={i < at ? 'none' : '4 3'} markerEnd='url(#sync-arrow)'/>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = l => <button key={l} type='button' aria-pressed={level === l} style={btn(level === l)} onClick={() => setLevel(l)}>{l}</button>;
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='Each level waits one stop further, if a synchronous standby is named' fontSize='13'>
<defs><marker id='sync-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each level waits one stop further, if a synchronous standby is named</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The WAL's route. Blue: what COMMIT waits for before it returns. Dashed: what happens later.</text>
<g data-claude-anchor='primary'><rect x='24' y='72' width='276' height='138' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='primary' x='38' y='94' fontWeight='600' fill={ink}>The primary</text></g>
<g data-claude-anchor='standby'><rect x='324' y='72' width='412' height='138' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>{standby && <text data-claude-text-id='standby' x='338' y='94' fontWeight='600' fill={ink}>The synchronous standby</text>}{!standby && <text data-claude-text-id='replicas' x='338' y='94' fontWeight='600' fill={ink}>A replica, which no commit waits for</text>}</g>
<g data-claude-anchor='stops'>{[0, 1, 2, 3, 4].map(stop)}{[0, 1, 2, 3].map(hop)}
<text data-claude-text-id='stop-1' x={mid(0)} y='128' textAnchor='middle' fontWeight='600' fill={ink}>In memory</text><text data-claude-text-id='stop-1-how' x={mid(0)} y='146' textAnchor='middle' fontSize='12' fill={ink}>written</text>
<text data-claude-text-id='stop-2' x={mid(1)} y='128' textAnchor='middle' fontWeight='600' fill={ink}>On its disk</text><text data-claude-text-id='stop-2-how' x={mid(1)} y='146' textAnchor='middle' fontSize='12' fill={ink}>flushed</text>
<text data-claude-text-id='stop-3' x={mid(2)} y='128' textAnchor='middle' fontWeight='600' fill={ink}>In its OS</text><text data-claude-text-id='stop-3-how' x={mid(2)} y='146' textAnchor='middle' fontSize='12' fill={ink}>written</text>
<text data-claude-text-id='stop-4' x={mid(3)} y='128' textAnchor='middle' fontWeight='600' fill={ink}>On its disk</text><text data-claude-text-id='stop-4-how' x={mid(3)} y='146' textAnchor='middle' fontSize='12' fill={ink}>flushed</text>
<text data-claude-text-id='stop-5' x={mid(4)} y='128' textAnchor='middle' fontWeight='600' fill={ink}>Queries see it</text><text data-claude-text-id='stop-5-how' x={mid(4)} y='146' textAnchor='middle' fontSize='12' fill={ink}>applied</text></g>
<g data-claude-anchor='returns'><path d={`M${mid(at)} 246V222`} fill='none' stroke={accent} strokeWidth='2'/><path d={`M${mid(at) - 6} 225L${mid(at)} 214L${mid(at) + 6} 225z`} fill={accent}/><text data-claude-text-id='returns' x={mid(at)} y='264' textAnchor='middle' fontWeight='600' fill={ink}>COMMIT returns</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{at === 0 && <span data-claude-text-id='dies-off'>If the primary dies right after: the last few commits can be lost</span>}
{at === 1 && <span data-claude-text-id='dies-local'>If the primary dies right after: what no replica had received is lost if one takes over</span>}
{at === 2 && <span data-claude-text-id='dies-write'>If the primary dies right after: safe, unless the standby's machine fails too</span>}
{at === 3 && <span data-claude-text-id='dies-on'>If the primary dies right after: safe on two disks</span>}
{at === 4 && <span data-claude-text-id='dies-apply'>If the primary dies right after: safe, and the standby's readers see the write</span>}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>{LEVELS.map(pick)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13, marginTop: 8 }}>
<button type='button' aria-pressed={standby} style={btn(standby)} onClick={() => setStandby(true)}>A synchronous standby</button>
<button type='button' aria-pressed={!standby} style={btn(!standby)} onClick={() => setStandby(false)}>None named</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{level === 'off' && <span data-claude-text-id='say-off'>COMMIT waits for no disk at all. The primary flushes the WAL a moment later, and the database stays consistent either way.</span>}
{standby && level === 'local' && <span data-claude-text-id='say-local'>COMMIT waits for the primary's own disk. The standby gets the WAL too, but nobody waits for it.</span>}
{standby && level === 'remote_write' && <span data-claude-text-id='say-write'>The standby's operating system has the WAL. It reaches the standby's disk a moment later.</span>}
{standby && level === 'on' && <span data-claude-text-id='say-on'>The default. The standby has the WAL on its disk before the primary answers.</span>}
{standby && level === 'remote_apply' && <span data-claude-text-id='say-apply'>The longest wait: the standby has replayed the commit too, so its queries already see the write.</span>}
{!standby && level === 'local' && <span data-claude-text-id='say-none-local'>With no standby to ask, this is as far as any commit waits. A replica gets the WAL on its own time.</span>}
{!standby && level !== 'off' && level !== 'local' && <span>{`With no standby to ask, '${level}' waits no longer than 'local'.${level === 'on' ? ' This is how the lab\'s cluster runs.' : ''}`}</span>}
</div>
</div>
</div>;
};
