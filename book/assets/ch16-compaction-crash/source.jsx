const OLD = [{ key: 'gone', value: 'v1' }, { key: 'other', value: 'v1' }], NEW = [{ key: 'other', value: 'v2' }, { key: 'gone', value: null }];
const compact = (segments, keep) => { const latest = new Map(); segments.flat().forEach(r => latest.set(r.key, r)); return [...latest.values()].filter(r => keep || r.value !== null).sort((a, b) => a.key < b.key ? -1 : 1); };
const open = segments => { const index = new Map(); segments.flat().forEach(r => r.value === null ? index.delete(r.key) : index.set(r.key, r.value)); return index; };
const files = (at, keep) => { const small = compact([OLD, NEW], keep); return { one: at === 'deleted' ? null : OLD, two: at === 'before' ? NEW : small, temp: at === 'before' ? small : null }; };
const replayed = f => f.one ? [f.one, f.two] : [f.two];
export default () => {
const [at, setAt] = useState('renamed');
const [keep, setKeep] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const f = files(at, keep), index = open(replayed(f)), back = index.has('gone');
const wins = (key, seg) => replayed(f).filter(x => x.some(r => r.key === key)).at(-1) === seg;
const chip = (r, i, y, seg) => { const x = 226 + i * 116, dead = r.value === null, on = seg !== null && wins(r.key, seg), wrong = on && r.key === 'gone' && !dead, col = wrong ? bad : on ? accent : edge; return <g key={r.key} opacity={seg === null ? 0.5 : 1}><rect x={x} y={y + 13} width='108' height='34' rx='8' fill={wrong ? bad : on ? accent : tint} fillOpacity={on ? 0.14 : 1} stroke={col} strokeWidth={on ? 2 : 1.25}/><text x={x + 54} y={y + 35} textAnchor='middle' fill={ink}>{dead ? 'gone: deleted' : `${r.key} = ${r.value}`}</text></g>; };
const file = (y, live) => <rect x='24' y={y} width='440' height='60' rx='8' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray={live ? 'none' : '4 4'}/>;
const arrow = (y, n) => <g><path d={`M464 ${y}H520`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#crash-arrow)'/><text x='490' y={y - 8} textAnchor='middle' fontSize='12' fill={quiet}>{n}</text></g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, margin: on ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer' });
const line = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 8 };
return <div>
<svg viewBox='0 0 760 342' role='img' aria-label='Drop the tombstones, and one crash brings a deleted key back' fontSize='13'>
<defs><marker id='crash-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Drop the tombstones, and one crash brings a deleted key back</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Open replays the segments, oldest first. The last record of each key wins: it's outlined in color.</text>
<text data-claude-text-id='head-disk' x='24' y='86' fontWeight='600' fill={ink}>On the disk after the crash</text><text data-claude-text-id='head-index' x='522' y='86' fontWeight='600' fill={ink}>The index Open builds</text>
<g data-claude-anchor='segment-1'>{file(98, f.one !== null)}<text data-claude-text-id='one-name' x='40' y='123' fontWeight='600' fill={ink}>000001.seg</text><text x='40' y='143' fontSize='12' fill={quiet}>{f.one ? 'the oldest segment' : 'deleted'}</text>{f.one && f.one.map((r, i) => chip(r, i, 98, f.one))}</g>
<g data-claude-anchor='segment-2'>{file(170, true)}<text data-claude-text-id='two-name' x='40' y='195' fontWeight='600' fill={ink}>000002.seg</text><text x='40' y='215' fontSize='12' fill={quiet}>{f.temp ? 'not replaced yet' : 'the compacted file, renamed'}</text>{f.two.map((r, i) => chip(r, f.two.length === 1 ? 1 : i, 170, f.two))}{!f.temp && !keep && <text data-claude-text-id='two-none' x='280' y='205' textAnchor='middle' fontSize='12' fill={ink}>no tombstone</text>}</g>
<g data-claude-anchor='temporary'>{file(242, false)}<text data-claude-text-id='temp-name' x='40' y='267' fontWeight='600' fill={f.temp ? ink : quiet}>000002.seg.compact</text><text x='40' y='287' fontSize='12' fill={quiet}>{f.temp ? 'temporary: Open deletes it' : 'renamed to 000002.seg'}</text>{f.temp && f.temp.map((r, i) => chip(r, f.temp.length === 1 ? 1 : i, 242, null))}{f.temp && !keep && <text data-claude-text-id='temp-none' x='280' y='277' textAnchor='middle' fontSize='12' fill={quiet}>no tombstone</text>}</g>
<g data-claude-anchor='index'>{f.one && arrow(128, '1st')}{arrow(200, f.one ? '2nd' : 'only')}<rect x='522' y='98' width='214' height='204' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>
<rect x='538' y='140' width='182' height='50' rx='8' fill={back ? bad : 'none'} fillOpacity='0.12' stroke={back ? bad : edge} strokeWidth={back ? 2 : 1.25} strokeDasharray={back ? 'none' : '4 4'}/><text x='629' y={back ? 161 : 170} textAnchor='middle' fontWeight={back ? 600 : 400} fill={back ? ink : quiet}>{back ? `gone = ${index.get('gone')}` : 'gone: not in the index'}</text>{back && <text data-claude-text-id='came-back' x='629' y='179' textAnchor='middle' fontSize='12' fill={ink}>came back, though deleted</text>}
<rect x='538' y='210' width='182' height='50' rx='8' fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='2'/><text x='629' y='240' textAnchor='middle' fill={ink}>{`other = ${index.get('other')}`}</text></g>
<text data-claude-text-id='newest' x='24' y='326' fontSize='12' fill={quiet}>The newest segment, 000003.seg, is empty here: a compaction first starts a new one, if it has to.</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{back ? `Open finds gone = ${index.get('gone')}: a deleted key came back` : `Open finds only other = ${index.get('other')}, as it should`}</div>
<div style={line}><span data-claude-text-id='crash-label' style={{ width: 84 }}>Crash</span>
<button type='button' aria-pressed={at === 'before'} style={btn(at === 'before')} onClick={() => setAt('before')}>before the rename</button>
<button type='button' aria-pressed={at === 'renamed'} style={btn(at === 'renamed')} onClick={() => setAt('renamed')}>after the rename</button>
<button type='button' aria-pressed={at === 'deleted'} style={btn(at === 'deleted')} onClick={() => setAt('deleted')}>after the deletes</button></div>
<div style={line}><span data-claude-text-id='tomb-label' style={{ width: 84 }}>Tombstones</span>
<button type='button' aria-pressed={keep} style={btn(keep)} onClick={() => setKeep(true)}>kept</button>
<button type='button' aria-pressed={!keep} style={btn(!keep)} onClick={() => setKeep(false)}>dropped</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{at === 'before' && <span data-claude-text-id='say-before'>The old segments are whole, so the crash cost nothing but the work. The compaction can run again.</span>}
{back && <span data-claude-text-id='say-back'>000001.seg outlived the crash with gone = v1, and nothing replayed after it says that gone was deleted.</span>}
{at === 'renamed' && keep && <span data-claude-text-id='say-kept'>000001.seg outlived the crash with gone = v1, but the compacted file is replayed after it, and its tombstone deletes the key again.</span>}
{at === 'deleted' && keep && <span data-claude-text-id='say-done-kept'>Only the compacted file is left. No older record of gone remains for the tombstone to override.</span>}
{at === 'deleted' && !keep && <span data-claude-text-id='say-done-dropped'>Only the compacted file is left, so here the missing tombstone does no harm. One step earlier, it did.</span>}
</div>
</div>
</div>;
};
