const LIMIT = 16, KEPT = 4;
const may = (s, kind) => s.running.length < (kind === 'save' ? LIMIT : LIMIT - KEPT);
const start = (s, kind) => ({ ...s, running: [...s.running, kind] });
const arrive = (s, kind) => {
if (may(s, kind)) return { ...start(s, kind), did: `${kind}-starts` };
if (kind === 'save' && s.saves < 100) return { ...s, saves: s.saves + 1, did: 'save-waits' };
if (kind === 'note' && s.notes < 50) return { ...s, notes: s.notes + 1, did: 'note-waits' };
return { ...s, refused: [...s.refused, kind], did: `${kind}-refused` };
};
const finish = s => {
const left = { ...s, running: s.running.slice(1) };
if (left.saves > 0 && may(left, 'save')) return { ...start(left, 'save'), saves: left.saves - 1, did: 'save-next' };
if (left.notes > 0 && may(left, 'note')) return { ...start(left, 'note'), notes: left.notes - 1, did: 'note-next' };
return { ...left, did: left.notes > 0 ? 'still-full' : 'nobody' };
};
const timeout = s => ({ ...s, refused: [...s.refused, ...Array.from({ length: s.saves }, () => 'save'), ...Array.from({ length: s.notes }, () => 'note')], saves: 0, notes: 0, did: 'timeout' });
const empty = () => ({ running: [], saves: 0, notes: 0, refused: [], did: 'empty' });
const first = () => ({ ...['list', 'list', 'save', 'list', 'note', 'list', 'list', 'note', 'list', 'list', 'save', 'list', 'save', 'note', 'list', 'note'].reduce(arrive, empty()), did: 'first' });
const tally = (list, kind) => { const n = list.filter(k => k === kind).length; return `${n} ${kind}${n === 1 ? '' : 's'}`; };
export default () => {
const [s, setS] = useState(first);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = i => 24 + i * 44.2 + (i > 11 ? 8 : 0), n = s.running.length, wait = s.saves + s.notes, none = s.refused.length === 0;
const cell = (kind, i) => <g key={i}><rect x={X(i)} y='104' width='40' height='44' rx='8' fill={kind === 'save' ? accent : 'none'} fillOpacity='0.14' stroke={kind === 'save' ? accent : edge} strokeWidth={kind === 'save' ? 2 : 1.25} strokeDasharray={kind === '' ? '3 4' : 'none'}/><text x={X(i) + 20} y='130' textAnchor='middle' fontSize='12' fill={ink}>{kind}</text></g>;
const queue = (kind, count, y) => <g>{Array.from({ length: Math.min(count, 10) }, (_, i) => <g key={i}><rect x={164 + i * 44.2} y={y} width='40' height='32' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={184 + i * 44.2} y={y + 21} textAnchor='middle' fontSize='12' fill={ink}>{kind}</text></g>)}<text x={164 + Math.min(count, 10) * 44.2 + 6} y={y + 21} fontSize='12' fill={quiet}>{count > 10 ? `and ${count - 10} more` : count === 0 ? 'none' : ''}</text></g>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 324' role='img' aria-label='Once 12 requests run, only saves and sign-ins may start' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Once 12 requests run, only saves and sign-ins may start</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One copy runs at most 16 at once. Blue: a save. Grey: waiting, for 100 ms at most.</text>
<g data-claude-anchor='running'><text data-claude-text-id='running' x='24' y='88' fontWeight='600' fill={ink}>Running, oldest first</text><text data-claude-text-id='past-line' x='736' y='88' textAnchor='end' fontSize='12' fill={ink}>saves and sign-ins only</text>{Array.from({ length: LIMIT }, (_, i) => cell(s.running.at(i) && i < n ? s.running.at(i) : '', i))}<path d={`M${X(12) - 6} 76V158`} stroke={ink} strokeWidth='1.5'/></g>
<g data-claude-anchor='waiting'><text data-claude-text-id='saves-wait' x='24' y='199' fontWeight='600' fill={ink}>Saves waiting</text>{queue('save', s.saves, 178)}<text data-claude-text-id='notes-wait' x='24' y='241' fontWeight='600' fill={ink}>Notes waiting</text>{queue('note', s.notes, 220)}</g>
<g data-claude-anchor='refused'><text data-claude-text-id='refused' x='24' y='283' fontWeight='600' fill={ink}>Refused, 503</text><rect x='164' y='262' width='262' height='32' rx='8' fill={none ? 'none' : bad} fillOpacity='0.12' stroke={none ? edge : bad} strokeWidth={none ? 1.25 : 2}/><text x='180' y='283' fill={ink}>{none ? 'none' : `${tally(s.refused, 'list')}, ${tally(s.refused, 'note')}, ${tally(s.refused, 'save')}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${n} of 16 running, ${wait} waiting, ${s.refused.length} refused`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(false)} onClick={() => setS(p => arrive(p, 'list'))}>A list</button>
<button type='button' style={btn(false)} onClick={() => setS(p => arrive(p, 'note'))}>A note</button>
<button type='button' style={btn(false)} onClick={() => setS(p => arrive(p, 'save'))}>A save</button>
<button type='button' disabled={n === 0} style={btn(n === 0)} onClick={() => setS(finish)}>One finishes</button>
<button type='button' disabled={wait === 0} style={btn(wait === 0)} onClick={() => setS(timeout)}>100 ms pass</button>
<button type='button' disabled={n === 0 && none} style={btn(n === 0 && none)} onClick={() => setS(empty())}>Start empty</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.did === 'first' && <span data-claude-text-id='say-first'>The last save started past the line. After it, two notes and a list arrived: the notes wait, and the list was refused at once.</span>}
{s.did === 'empty' && <span data-claude-text-id='say-empty'>Nothing runs, so anything may start.</span>}
{s.did === 'list-starts' && <span data-claude-text-id='say-list-starts'>Fewer than 12 were running, so the list started at once.</span>}
{s.did === 'note-starts' && <span data-claude-text-id='say-note-starts'>Fewer than 12 were running, so the note started at once.</span>}
{s.did === 'save-starts' && <span data-claude-text-id='say-save-starts'>Fewer than 16 were running, so the save started at once.</span>}
{s.did === 'list-refused' && <span data-claude-text-id='say-list-refused'>12 or more are running, so the list was refused at once. Lists never wait.</span>}
{s.did === 'note-waits' && <span data-claude-text-id='say-note-waits'>12 or more are running, so the note waits. Once fewer than 12 run, the oldest waiting note starts.</span>}
{s.did === 'note-refused' && <span data-claude-text-id='say-note-refused'>50 notes wait already, the most that may, so this one was refused at once.</span>}
{s.did === 'save-waits' && <span data-claude-text-id='say-save-waits'>All 16 are running, so even a save has to wait. It will go before any note.</span>}
{s.did === 'save-refused' && <span data-claude-text-id='say-save-refused'>100 saves wait already, the most that may, so this one was refused at once.</span>}
{s.did === 'save-next' && <span data-claude-text-id='say-save-next'>The oldest one finished, and the save that had waited longest took its slot.</span>}
{s.did === 'note-next' && <span data-claude-text-id='say-note-next'>The oldest one finished, which left 11 running, so the note that had waited longest started.</span>}
{s.did === 'still-full' && <span data-claude-text-id='say-still-full'>The oldest one finished, but 12 or more still run, so no note may start yet.</span>}
{s.did === 'nobody' && <span data-claude-text-id='say-nobody'>The oldest one finished, and nobody was waiting.</span>}
{s.did === 'timeout' && <span data-claude-text-id='say-timeout'>Nothing finished in those 100 ms, so everyone who was waiting got a 503.</span>}
</div>
</div>
</div>;
};
