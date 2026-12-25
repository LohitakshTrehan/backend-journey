const MOST = 49;
const fresh = () => ({ stored: 41, last: 41, marks: [{ seq: 41, was: 'shown' }], sync: null, again: false, now: [41], say: 'Bo has everything. Send a message, or lose one.' });
const mark = (s, seq, was) => ({ ...s, marks: [...s.marks.filter(m => m.seq !== seq), { seq, was }] });
const ask = s => s.sync ? { ...s, again: true } : { ...s, sync: { after: s.last, to: s.stored } };
const receive = (s, seq, was) => seq <= s.last ? mark(s, seq, 'repeat') : seq > s.last + 1 ? ask(mark(s, seq, 'gap')) : { ...mark(s, seq, was), last: seq };
const live = (s, seq) => { const t = { ...receive(s, seq, 'shown'), now: [seq] }; return { ...t, say: seq <= s.last ? `Bo already has ${seq}, so his client drops it.` : seq === s.last + 1 ? `${seq} is the next seq, so Bo's client shows it.` : s.sync ? `${seq} still isn't next after ${s.last}. A sync is out already, so the client drops ${seq}, and will ask again when that one ends.` : `${seq} isn't next after ${s.last}, so Bo's client drops it, and asks the server for everything after ${s.last}.` }; };
const arrive = s => live({ ...s, stored: s.stored + 1 }, s.stored + 1);
const lose = s => { const seq = s.stored + 1; return { ...mark({ ...s, stored: seq }, seq, 'lost'), now: [seq], say: s.sync ? `${seq} is stored, but it never reached Bo. The sync that's out had already read Postgres.` : `${seq} is stored, but it never reached Bo. Nothing has told him yet.` }; };
const repeat = s => live(s, s.stored);
const answer = s => {
const seqs = Array.from({ length: s.sync.to - s.sync.after }, (_, i) => s.sync.after + 1 + i);
const got = seqs.reduce((t, seq) => receive(t, seq, 'synced'), s), done = { ...got, sync: null, again: false, now: seqs }, next = got.again ? ask(done) : done;
const words = seqs.length === 0 ? 'The answer held nothing new.' : seqs.length === 1 && seqs.at(0) <= s.last ? `The answer brought ${seqs.at(0)}, which Bo already has, so his client drops it.` : seqs.length === 1 ? `The answer brought ${seqs.at(0)}, the next seq.` : `The answer brought ${seqs.at(0)} ${seqs.length === 2 ? 'and' : 'to'} ${seqs.at(-1)}, in order, so each was the next one.`;
return { ...next, say: got.again ? `${words} A message was dropped meanwhile, so the client asks again, for everything after ${next.last}.` : words };
};
const opening = () => arrive(lose(fresh()));
export default () => {
const [s, setS] = useState(opening);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = seq => 168 + (seq - 41) * 62, all = Array.from({ length: s.stored - 40 }, (_, i) => 41 + i), was = seq => s.marks.find(m => m.seq === seq).was;
const cell = (seq, y, o) => <g><rect x={X(seq)} y={y} width='54' height='34' rx='8' fill={o.fill ?? 'none'} fillOpacity={o.fill === accent || o.fill === bad ? 0.14 : 1} stroke={o.line ?? edge} strokeWidth={o.line ? 2 : 1.25} strokeDasharray={o.open ? '4 4' : 'none'}/>{!o.blank && <text x={X(seq) + 27} y={y + 22} textAnchor='middle' fontWeight='600' fill={ink}>{seq}</text>}</g>;
const asked = s.sync && s.sync.to > s.sync.after ? s.sync : null;
const look = seq => { const hot = s.now.includes(seq), w = was(seq); return w === 'lost' ? { open: true, line: bad, fill: bad } : { fill: hot ? accent : w === 'gap' || w === 'repeat' ? tint : 'none', line: hot ? accent : undefined }; };
const words = w => w === 'lost' ? ['lost', ''] : w === 'gap' ? ['not next:', 'dropped'] : w === 'repeat' ? ['repeat:', 'dropped'] : w === 'synced' ? ['shown,', 'by a sync'] : ['shown', ''];
const again = repeat(s), still = again.say === s.say, full = s.stored >= MOST;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 306' role='img' aria-label='Bo&apos;s screen never skips a number, whatever the network does' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Bo's screen never skips a number, whatever the network does</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>His client shows only the next seq. For anything further on, it asks for all it's missing: a sync.</text>
<g data-claude-anchor='stored'><text data-claude-text-id='stored' x='24' y='98' fontWeight='600' fill={ink}>Stored in Postgres</text>{all.map(seq => <g key={seq}>{cell(seq, 76, {})}</g>)}</g>
{asked && <g data-claude-anchor='sync'><path d={`M${X(asked.after + 1)} 116v7H${X(asked.to) + 54}v-7`} fill='none' stroke={accent} strokeWidth='1.5'/><text data-claude-text-id='in-sync' x={(X(asked.after + 1) + X(asked.to) + 54) / 2} y='140' textAnchor='middle' fontSize='12' fill={ink}>the sync will bring</text></g>}
<g data-claude-anchor='reached'><text data-claude-text-id='reached' x='24' y='180' fontWeight='600' fill={ink}>What reached Bo</text>{all.map(seq => <g key={seq}>{cell(seq, 158, look(seq))}<text x={X(seq) + 27} y='208' textAnchor='middle' fontSize='12' fill={ink}>{words(was(seq)).at(0)}</text><text x={X(seq) + 27} y='223' textAnchor='middle' fontSize='12' fill={ink}>{words(was(seq)).at(1)}</text></g>)}</g>
<g data-claude-anchor='screen'><text data-claude-text-id='screen' x='24' y='268' fontWeight='600' fill={ink}>Bo's screen</text>{all.map(seq => <g key={seq}>{cell(seq, 246, seq <= s.last ? {} : { open: true, blank: true })}</g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Stored up to ${s.stored}. Bo has up to ${s.last}. ${s.sync ? 'A sync is out' : 'No sync is out'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={full} style={btn(full)} onClick={() => setS(arrive)}>Next message arrives</button>
<button type='button' disabled={full} style={btn(full)} onClick={() => setS(lose)}>Next one is lost</button>
<button type='button' disabled={still} style={btn(still)} onClick={() => setS(repeat)}>The last one repeats</button>
<button type='button' disabled={!s.sync} style={btn(!s.sync)} onClick={() => setS(answer)}>The sync answers</button>
<button type='button' style={btn(false)} onClick={() => setS(fresh())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{s.say}</div>
</div>
</div>;
};
