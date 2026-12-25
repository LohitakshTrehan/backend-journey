const WAYS = [
{ id: 'commit', button: 'Write, then publish', dies: 1, steps: ['commits the note', 'publishes the event'] },
{ id: 'publish', button: 'Publish, then write', dies: 1, steps: ['publishes the event', 'commits the note'] },
{ id: 'outbox', button: 'Outbox and a relay', dies: 3, steps: ['updates the note', 'adds outbox row', 'commits', 'publishes it', 'marks it sent'] }];
const outcome = (id, dies) => id === 'commit' ? { note: dies > 0, sent: dies > 1 ? 1 : 0 } : id === 'publish' ? { note: dies > 1, sent: dies > 0 ? 1 : 0 } : { note: dies > 2, sent: dies === 4 ? 2 : dies > 2 ? 1 : 0 };
const status = (id, i, dies) => id !== 'outbox' ? (i < dies ? 'done' : 'never ran') : i < 3 ? (dies > 2 ? 'done' : i < dies ? 'undone' : 'never ran') : dies < 3 ? 'no row to send' : i >= dies ? 'when it next runs' : i === 3 && dies === 4 ? 'done, then again' : 'done';
const verdict = (id, dies) => { const r = outcome(id, dies); return r.sent === 2 ? 'Sent twice: consumers must ignore the second' : r.note && r.sent === 0 ? 'The note changed, and nobody will ever hear' : !r.note && r.sent === 1 ? 'Everyone heard of a change that never happened' : !r.note ? 'Nothing happened, anywhere' : id === 'outbox' && dies === 3 ? 'Sent once, when the relay next runs' : 'The note changed, and everyone heard once'; };
export default () => {
const [id, setId] = useState('commit');
const [dies, setDies] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const way = WAYS.find(w => w.id === id), count = way.steps.length, r = outcome(id, dies), wrong = r.note !== (r.sent > 0), box = id === 'outbox';
const W = (688 - (count - 1) * 16) / count, X = i => 36 + i * (W + 16), cut = dies === 0 ? 28 : dies === count ? 732 : X(dies) - 8;
const cell = (x, col, on) => <g><rect x={x} y='222' width='228' height='54' rx='8' fill={on ? col : 'none'} fillOpacity='0.12' stroke={on ? col : edge} strokeWidth={on ? 2 : 1.25}/></g>;
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: on ? '5px 11px' : '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 300' role='img' aria-label='Two writes can be cut apart; one transaction cannot' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two writes can be cut apart; one transaction can't</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A note gets a new title. The process dies at the red line; below is what's left once it has restarted.</text>
<g data-claude-anchor='steps'>{box && <rect x='30' y='94' width={3 * W + 44} height='86' rx='8' fill={tint}/>}
{way.steps.map((s, i) => { const st = status(id, i, dies), later = st === 'when it next runs' || st === 'done, then again', gone = st === 'never ran' || st === 'no row to send'; return <g key={`${id}${i}`} opacity={gone ? 0.4 : 1}><rect x={X(i)} y='102' width={W} height='48' rx='8' fill={page} stroke={edge} strokeWidth='1.25' strokeDasharray={st === 'undone' ? '4 4' : 'none'}/>{later && <rect x={X(i)} y='102' width={W} height='48' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>}<text x={X(i) + W / 2} y='122' textAnchor='middle' fontWeight='600' fill={ink}>{s}</text><text x={X(i) + W / 2} y='140' textAnchor='middle' fontSize='12' fill={ink}>{st}</text></g>; })}
{box && <text data-claude-text-id='who-app' x={X(1) + W / 2} y='170' textAnchor='middle' fontSize='12' fill={quiet}>the notes app, in one transaction</text>}
{box && <text data-claude-text-id='who-relay' x={X(4) - 8} y='170' textAnchor='middle' fontSize='12' fill={quiet}>the relay, from the outbox table</text>}
{!box && <text data-claude-text-id='who-both' x='380' y='170' textAnchor='middle' fontSize='12' fill={quiet}>the notes app, writing to Postgres and to the broker</text>}</g>
<g data-claude-anchor='crash'><path d={`M${cut} 90V157`} fill='none' stroke={bad} strokeWidth='3'/><text data-claude-text-id='dies' x={Math.min(706, Math.max(54, cut))} y='82' textAnchor='middle' fontWeight='600' fill={ink}>dies here</text></g>
<g data-claude-anchor='left-over'><text data-claude-text-id='left' x='24' y='212' fontWeight='600' fill={ink}>What's left</text>
{cell(24, accent, false)}<text data-claude-text-id='h-note' x='38' y='242' fontSize='12' fill={quiet}>The note in Postgres</text><text x='38' y='263' fontWeight='600' fill={ink}>{r.note ? 'new title' : 'old title'}</text>
{cell(266, accent, false)}<text data-claude-text-id='h-sent' x='280' y='242' fontSize='12' fill={quiet}>Events sent</text><text x='280' y='263' fontWeight='600' fill={ink}>{r.sent === 0 ? 'none' : r.sent === 1 ? '1, with the new title' : '2, and one is a copy'}</text>
{cell(508, wrong ? bad : accent, true)}<text data-claude-text-id='h-others' x='522' y='242' fontSize='12' fill={quiet}>What other services have</text><text x='522' y='263' fontWeight='600' fill={ink}>{`${r.sent > 0 ? 'new title' : 'old title'}${wrong ? ': wrong' : ', the same'}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{verdict(id, dies)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={btn(w.id === id, false)} onClick={() => { setId(w.id); setDies(w.dies); }}>{w.button}</button>)}
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}><span data-claude-text-id='move'>It dies</span>
<button type='button' disabled={dies === 0} style={btn(false, dies === 0)} onClick={() => setDies(d => Math.max(0, d - 1))}>Earlier</button>
<button type='button' disabled={dies === count} style={btn(false, dies === count)} onClick={() => setDies(d => Math.min(count, d + 1))}>Later</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{dies === 0 && <span data-claude-text-id='say-none'>Nothing was written, so every copy still agrees.</span>}
{id === 'commit' && dies === 1 && <span data-claude-text-id='say-lost'>The commit stays, and the process that was about to publish is gone. Nothing in the database says an event is owed.</span>}
{id === 'publish' && dies === 1 && <span data-claude-text-id='say-false'>The event is out and can't be taken back, and the write it describes never reached Postgres.</span>}
{!box && dies === 2 && <span data-claude-text-id='say-lucky'>Both writes finished before the crash. Nothing makes that so: move the line one step earlier.</span>}
{box && (dies === 1 || dies === 2) && <span data-claude-text-id='say-undone'>The transaction never committed, so Postgres undoes it. The note's change and its event disappear together.</span>}
{box && dies === 3 && <span data-claude-text-id='say-waits'>The event is a committed row, so it outlives the crash. The relay finds it unmarked, and publishes it.</span>}
{box && dies === 4 && <span data-claude-text-id='say-twice'>The broker has the event, but the row isn't marked. The restarted relay can't tell, so it publishes the row again.</span>}
{box && dies === 5 && <span data-claude-text-id='say-marked'>The row is marked, so the restarted relay passes over it.</span>}
</div>
</div>
</div>;
};
