const NAMES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const readCmd = who => `XREADGROUP GROUP workers ${who} COUNT 1 STREAMS jobs >`;
const start = () => ({ jobs: 3, next: 2, acked: [0], pending: [{ job: 1, who: 'anna', idle: 0 }], running: [{ job: 1, who: 'anna' }], dead: false, cmd: readCmd('anna'), reply: 'job B', last: 'start' });
const add = s => ({ ...s, jobs: s.jobs + 1, cmd: `XADD jobs * id ${NAMES.at(s.jobs)}`, reply: 'the new entry\'s id', last: 'add' });
const read = (s, who) => s.next < s.jobs ? { ...s, next: s.next + 1, pending: [...s.pending, { job: s.next, who, idle: 0 }], running: [...s.running, { job: s.next, who }], cmd: readCmd(who), reply: `job ${NAMES.at(s.next)}`, last: 'read' } : { ...s, cmd: readCmd(who), reply: '(nil)', last: 'nil' };
const ack = (s, who) => { const run = s.running.find(q => q.who === who), listed = s.pending.some(q => q.job === run.job); return { ...s, pending: s.pending.filter(q => q.job !== run.job), running: s.running.filter(q => q !== run), acked: listed ? [...s.acked, run.job] : s.acked, cmd: `XACK jobs workers <${NAMES.at(run.job)}'s entry id>`, reply: listed ? '(integer) 1' : '(integer) 0', last: !listed ? 'late' : s.pending.find(q => q.job === run.job).who === who ? 'ack' : 'other' }; };
const crash = s => ({ ...s, running: s.running.filter(r => r.who !== 'anna'), dead: true, cmd: '', reply: '', last: 'crash' });
const wait = s => ({ ...s, pending: s.pending.map(p => ({ ...p, idle: p.idle + 60 })), cmd: '', reply: '', last: 'wait' });
const claim = s => { const due = s.pending.filter(p => p.idle >= 60), on = (p, who) => s.running.some(r => r.job === p.job && r.who === who); return { ...s, running: [...s.running, ...due.filter(p => !on(p, 'bob')).map(p => ({ job: p.job, who: 'bob' }))], pending: s.pending.map(p => p.idle >= 60 ? { ...p, who: 'bob', idle: 0 } : p), cmd: 'XAUTOCLAIM jobs workers bob 60000 0-0', reply: due.length > 0 ? due.map(p => `job ${NAMES.at(p.job)}`).join(', ') : 'an empty list', last: due.length === 0 ? 'none' : due.some(p => on(p, 'anna')) ? 'both' : 'claim' }; };
export default () => {
const [s, setS] = useState(start);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const X = i => 24 + i * 89.6, holder = i => s.pending.find(p => p.job === i), has = who => { const held = s.running.filter(r => r.who === who).map(r => NAMES.at(r.job)); return held.length > 3 ? `${held.length} jobs` : held.join(', '); };
const shown = s.pending.slice(0, 3);
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const B = (label, off, next) => <button type='button' disabled={off} style={btn(off)} onClick={() => setS(next)}>{label}</button>;
return <div>
<svg viewBox='0 0 760 342' role='img' aria-label='Nothing leaves the stream; the pending list is what changes' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Nothing leaves the stream; the pending list is what changes</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One stream, one group of two workers. The pending list holds what was handed out and not acked yet.</text>
<g data-claude-anchor='stream'><text data-claude-text-id='stream' x='24' y='84' fontWeight='600' fill={ink}>The stream, jobs</text>
{Array.from({ length: s.jobs }, (_, i) => { const p = holder(i), done = s.acked.includes(i); return <g key={i}><rect x={X(i)} y='96' width='80' height='42' rx='8' fill={p ? accent : done ? tint : 'none'} fillOpacity={p ? 0.14 : 1} stroke={p ? accent : edge} strokeWidth={p ? 2 : 1.25}/><text x={X(i) + 40} y='122' textAnchor='middle' fontSize='15' fontWeight='600' fill={done ? quiet : ink}>{NAMES.at(i)}</text><text x={X(i) + 40} y='156' textAnchor='middle' fontSize='12' fill={p ? ink : quiet}>{p ? `${p.who} has it` : done ? 'acked' : 'not read yet'}</text></g>; })}
<path d={`M${X(s.next) - 4.8} 90V170`} fill='none' stroke={ink} strokeWidth='1.5' strokeDasharray='4 4'/><text data-claude-text-id='marker' x={X(s.next) - 4.8} y='186' textAnchor={s.next > 6 ? 'end' : 'middle'} fontSize='12' fill={ink}>handed out up to here</text></g>
<g data-claude-anchor='pending-list'><text data-claude-text-id='pending' x='24' y='220' fontWeight='600' fill={ink}>The pending list</text><rect x='24' y='232' width='356' height={26 + Math.max(1, shown.length) * 25} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><path d='M24 258H380' stroke={edge} strokeWidth='1.25' fill='none'/>
<text data-claude-text-id='h-job' x='40' y='250' fontSize='12' fill={quiet}>job</text><text data-claude-text-id='h-who' x='130' y='250' fontSize='12' fill={quiet}>held by</text><text data-claude-text-id='h-idle' x='250' y='250' fontSize='12' fill={quiet}>last handed out</text>
{shown.length === 0 && <text data-claude-text-id='none' x='40' y='276' fill={quiet}>empty</text>}
{shown.map((p, i) => <g key={p.job}><text x='40' y={276 + i * 25} fontWeight='600' fill={ink}>{NAMES.at(p.job)}</text><text x='130' y={276 + i * 25} fill={ink}>{p.who}</text><text x='250' y={276 + i * 25} fill={ink}>{`${p.idle} s ago`}</text></g>)}
{s.pending.length > 3 && <text x='396' y='326' fontSize='12' fill={quiet}>{`and ${s.pending.length - 3} more`}</text>}</g>
<g data-claude-anchor='workers'><text data-claude-text-id='workers' x='440' y='220' fontWeight='600' fill={ink}>The workers</text>
<rect x='440' y='232' width='140' height='54' rx='8' fill={s.dead ? bad : 'none'} fillOpacity='0.12' stroke={s.dead ? bad : edge} strokeWidth={s.dead ? 2 : 1.25}/><text data-claude-text-id='anna' x='456' y='254' fontWeight='600' fill={ink}>anna</text><text x='456' y='273' fontSize='12' fill={ink}>{s.dead ? 'crashed' : has('anna') ? `working on ${has('anna')}` : 'free'}</text>
<rect x='596' y='232' width='140' height='54' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='bob' x='612' y='254' fontWeight='600' fill={ink}>bob</text><text x='612' y='273' fontSize='12' fill={ink}>{has('bob') ? `working on ${has('bob')}` : 'free'}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ ...mono, fontSize: 13, minHeight: 40, marginBottom: 12 }}>{s.cmd && <div>{`> ${s.cmd}`}</div>}{s.cmd && <div style={{ fontWeight: 600 }}>{s.reply}</div>}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{B('anna reads', s.dead, read(s, 'anna'))}{B('anna acks', s.dead || !has('anna'), !s.dead && has('anna') ? ack(s, 'anna') : s)}{B('anna crashes', s.dead, crash(s))}
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
{B('bob reads', false, read(s, 'bob'))}{B('bob acks', !has('bob'), has('bob') ? ack(s, 'bob') : s)}{B('bob claims', false, claim(s))}
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
{B('Add a job', s.jobs === 8, s.jobs < 8 ? add(s) : s)}{B('Wait 60 s', s.pending.length === 0, wait(s))}{B('Start again', false, start())}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'start' && <span data-claude-text-id='say-start'>A is done. anna holds B. C waits for someone to ask.</span>}
{s.last === 'add' && <span data-claude-text-id='say-add'>The web server appends a job. The workers aren't told: they have to ask.</span>}
{s.last === 'read' && <span data-claude-text-id='say-read'>The next entry nobody had been given yet. It goes on the pending list under that worker's name, and stays in the stream.</span>}
{s.last === 'nil' && <span data-claude-text-id='say-nil'>Nothing new to hand out. The stream isn't empty: every entry in it was already given to someone.</span>}
{s.last === 'ack' && <span data-claude-text-id='say-ack'>Off the pending list, and still in the stream.</span>}
{s.last === 'other' && <span data-claude-text-id='say-other'>Off the pending list, and still in the stream. An XACK names no worker, so anna's counts, though the list had this job under bob's name.</span>}
{s.last === 'crash' && s.pending.some(p => p.who === 'anna') && <span data-claude-text-id='say-crash'>Redis doesn't know. Whatever the list has under anna's name stays there.</span>}
{s.last === 'crash' && !s.pending.some(p => p.who === 'anna') && <span data-claude-text-id='say-crash-none'>Redis doesn't know. The list has nothing under anna's name, so no job is stuck.</span>}
{s.last === 'wait' && <span data-claude-text-id='say-wait'>Nobody acked in the last minute, so everything on the list looks abandoned.</span>}
{s.last === 'claim' && <span data-claude-text-id='say-claim'>Anything last handed out 60 seconds ago or more goes to bob, and its clock starts again. That includes a job bob held already.</span>}
{s.last === 'both' && <span data-claude-text-id='say-both'>anna hadn't crashed, she was only slow. Now some work is being done twice, which is why a handler must be safe to repeat.</span>}
{s.last === 'late' && <span data-claude-text-id='say-late'>The other worker's ack came first, so this job was off the list already.</span>}
{s.last === 'none' && <span data-claude-text-id='say-none'>Nothing on the list has waited 60 seconds since it was last handed out, so there's nothing to take over.</span>}
</div>
</div>
</div>;
};
