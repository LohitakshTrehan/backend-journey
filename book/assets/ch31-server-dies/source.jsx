const run = dies => {
const list = [], table = [];
let has = 42, sent = 0, published = 0, shown = 0;
const attempt = (server, stop) => {
sent += 1; list.push({ kind: 'send', again: sent > 1 });
if (stop === 'before') return;
const found = table.includes('k7'); if (!found) table.push('k7');
list.push({ kind: 'store', found });
if (stop === 'stored') return;
const next = has === 42; if (next) { has = 43; shown += 1; } published += 1;
list.push({ kind: 'publish', next });
if (stop === 'published') return;
list.push({ kind: 'ack' });
};
attempt('A', dies); list.push({ kind: 'die' }); attempt('B', 'never');
return { list, sent, stored: table.length, published, shown };
};
const place = list => { let y = 138; return list.map(e => { const at = y; y += e.kind === 'die' ? 66 : 34; return { ...e, y: at }; }); };
const times = n => n === 1 ? 'once' : 'twice';
export default () => {
const [dies, setDies] = useState('stored');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const r = run(dies), rows = place(r.list), death = rows.find(e => e.kind === 'die').y, acked = rows.find(e => e.kind === 'ack').y;
const ANN = 112, SRV = 330, PG = 524, BO = 676, END = 424;
const line = (x, a, b) => <path d={`M${x} ${a}V${b}`} stroke={edge} strokeWidth='1.25'/>;
const go = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#dies-arrow)'/>;
const head = (x, y) => <rect x={x - 55} y={y} width='110' height='28' rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>;
const say = (words, x, y, hot, wide) => <g>{hot && <rect x={x - wide / 2} y={y - 22} width={wide} height='20' rx='6' fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='1.5'/>}<text x={x} y={y - 8} textAnchor='middle' fontSize='12' fontWeight={hot ? 600 : 400} fill={ink}>{words}</text></g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 444' role='img' aria-label='Wherever server A dies, Bo sees the message once' fontSize='13'>
<defs><marker id='dies-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Wherever server A dies, Bo sees the message once</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. k7 is the clientMsgId. Each publish reaches Bo through Redis and his own server.</text>
<g data-claude-anchor='lifelines'>{line(ANN, 98, END)}{line(SRV, 98, death)}{line(SRV, death + 46, END)}{line(PG, 98, END)}{line(BO, 98, END)}</g>
<g data-claude-anchor='heads'>{head(ANN, 70)}{head(SRV, 70)}{head(PG, 70)}{head(BO, 70)}{head(SRV, death + 18)}<text data-claude-text-id='ann' x='112' y='89' textAnchor='middle' fontWeight='600' fill={ink}>Ann's client</text><text data-claude-text-id='server-a' x='330' y='89' textAnchor='middle' fontWeight='600' fill={ink}>Server A</text><text data-claude-text-id='postgres' x='524' y='89' textAnchor='middle' fontWeight='600' fill={ink}>Postgres</text><text data-claude-text-id='bo' x='676' y='89' textAnchor='middle' fontWeight='600' fill={ink}>Bo's client</text><text data-claude-text-id='server-b' x='330' y={death + 37} textAnchor='middle' fontWeight='600' fill={ink}>Server B</text></g>
<g data-claude-anchor='kept'><rect x={ANN - 5} y='138' width='10' height={acked - 138} fill={page}/><rect x={ANN - 5} y='138' width='10' height={acked - 138} rx='3' fill={dies === 'before' ? accent : tint} fillOpacity={dies === 'before' ? 0.3 : 1} stroke={dies === 'before' ? accent : edge} strokeWidth={dies === 'before' ? 2 : 1.25}/><text data-claude-text-id='kept' x='98' y={(138 + acked) / 2} textAnchor='end' fontSize='12' fontWeight={dies === 'before' ? 600 : 400} fill={ink}>kept until</text><text data-claude-text-id='kept-2' x='98' y={(138 + acked) / 2 + 16} textAnchor='end' fontSize='12' fontWeight={dies === 'before' ? 600 : 400} fill={ink}>the ack</text></g>
<g data-claude-anchor='death'><path d={`M${SRV - 8} ${death - 8}L${SRV + 8} ${death + 8}M${SRV + 8} ${death - 8}L${SRV - 8} ${death + 8}`} stroke={bad} strokeWidth='2.5' strokeLinecap='round'/><text data-claude-text-id='dies' x='348' y={death + 5} fontWeight='600' fill={ink}>server A dies</text></g>
<g data-claude-anchor='messages'>{rows.map(e => <g key={e.y}>{e.kind === 'send' && <g>{go(`M${ANN + 6} ${e.y}H${SRV - 2}`)}{say(e.again ? 'reconnects, sends k7 again' : 'sends it, with the id k7', 221, e.y, false, 0)}</g>}{e.kind === 'store' && <g>{go(`M${SRV} ${e.y}H${PG - 2}`)}{say(e.found ? 'k7 is already here, as 43' : 'stores it, as seq 43', 427, e.y, e.found && dies === 'stored', 172)}</g>}{e.kind === 'publish' && <g>{go(`M${SRV} ${e.y}H${BO - 2}`)}{say('publishes 43', 427, e.y, false, 0)}{say(e.next ? 'the next seq: shown' : 'has 43: drops it', 600, e.y, !e.next, 120)}</g>}{e.kind === 'ack' && <g>{go(`M${SRV} ${e.y}H${ANN + 7}`)}{say('acks 43', 221, e.y, false, 0)}</g>}</g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Sent ${times(r.sent)}, stored ${times(r.stored)}, published ${times(r.published)}, shown ${times(r.shown)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}><span data-claude-text-id='when'>Server A dies</span>
<button type='button' aria-pressed={dies === 'before'} style={btn(dies === 'before')} onClick={() => setDies('before')}>Before it stores</button>
<button type='button' aria-pressed={dies === 'stored'} style={btn(dies === 'stored')} onClick={() => setDies('stored')}>After it stores</button>
<button type='button' aria-pressed={dies === 'published'} style={btn(dies === 'published')} onClick={() => setDies('published')}>After it publishes</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{dies === 'before' && <span data-claude-text-id='say-before'>Only Ann's client still has the message, so the copy it kept is what saves it. Postgres has no k7, so server B stores it.</span>}
{dies === 'stored' && <span data-claude-text-id='say-stored'>43 is in Postgres, but nobody has been told. The kept copy comes again, and the stored k7 stops server B from storing it a second time.</span>}
{dies === 'published' && <span data-claude-text-id='say-published'>Ann's client saw no ack, so it sends again, and 43 goes out a second time. Bo's client has 43 already, and drops it.</span>}
</div>
</div>
</div>;
};
