export default () => {
const [crash, setCrash] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const L = 24, R = 396, END = 330, VOTE = 164, TOLD = 268;
const a = x => x + 46, c = x => x + 190, b = x => x + 294;
const lane = (x, y, to) => <path d={`M${x} ${y}V${to}`} fill='none' stroke={edge} strokeWidth='1.25'/>;
const head = (x, w) => <rect x={x - w / 2} y='100' width={w} height='28' rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>;
const held = x => <path d={crash ? `M${x - 6} ${END}V${VOTE}H${x + 6}V${END}` : `M${x - 6} ${TOLD}V${VOTE}H${x + 6}V${TOLD}Z`} fill={tint} stroke={line} strokeWidth='1.25'/>;
const go = (x1, x2, y) => <path d={`M${x1} ${y}H${x2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#ind-arrow)'/>;
const world = (x, yes) => <g><rect x={x} y='92' width='134' height='248' rx='10' fill={accent} fillOpacity='0.1' stroke={accent} strokeWidth='2'/>{lane(a(x), 128, VOTE)}{!crash && lane(a(x), TOLD, END)}{lane(c(x), 128, 198)}{lane(c(x), 226, crash ? 246 : END)}{lane(b(x), 128, yes ? VOTE : END)}{yes && !crash && lane(b(x), TOLD, END)}{head(a(x), 84)}{head(c(x), 96)}{head(b(x), 84)}{held(a(x))}{yes && held(b(x))}{go(a(x) + 6, c(x) - 2, VOTE)}{go(b(x) - (yes ? 6 : 0), c(x) + 2, VOTE)}<rect x={c(x) - 48} y='198' width='96' height='28' rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{crash && <path d={`M${c(x) - 7} 239l14 14M${c(x) + 7} 239l-14 14`} fill='none' stroke={bad} strokeWidth='2.5'/>}{!crash && go(c(x) - 4, a(x) + 8, TOLD)}{!crash && go(c(x) + 4, b(x) - (yes ? 8 : 2), TOLD)}{!crash && <circle cx={c(x)} cy={TOLD} r='4.5' fill={line}/>}</g>;
const btn = hot => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: hot ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', margin: hot ? 0 : 1, background: 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 362' role='img' aria-label='After its yes, Shard A cannot tell these two worlds apart on its own' fontSize='13'>
<defs><marker id='ind-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>After its yes, Shard A can't tell these two worlds apart on its own</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. Blue is all that Shard A sees. A grey bar: that shard said yes, and must keep its rows locked.</text>
<g data-claude-anchor='b-said-no'><text data-claude-text-id='no-world' x={L} y='80' fontWeight='600' fill={ink}>In one, Shard B voted no</text>{world(L, false)}
<text data-claude-text-id='no-a' x={a(L)} y='119' textAnchor='middle' fill={ink}>Shard A</text><text data-claude-text-id='no-c' x={c(L)} y='119' textAnchor='middle' fill={ink}>Coordinator</text><text data-claude-text-id='no-b' x={b(L)} y='119' textAnchor='middle' fill={ink}>Shard B</text>
<text data-claude-text-id='no-a-vote' x={L + 92} y='157' textAnchor='middle' fontWeight='600' fill={ink}>yes</text><text data-claude-text-id='no-b-vote' x={L + 244} y='157' textAnchor='middle' fontWeight='600' fill={ink}>no</text><text data-claude-text-id='no-decides' x={c(L)} y='216' textAnchor='middle' fontSize='12' fill={ink}>decides: abort</text></g>
<g data-claude-anchor='b-said-yes'><text data-claude-text-id='yes-world' x={R} y='80' fontWeight='600' fill={ink}>In the other, it voted yes</text>{world(R, true)}
<text data-claude-text-id='yes-a' x={a(R)} y='119' textAnchor='middle' fill={ink}>Shard A</text><text data-claude-text-id='yes-c' x={c(R)} y='119' textAnchor='middle' fill={ink}>Coordinator</text><text data-claude-text-id='yes-b' x={b(R)} y='119' textAnchor='middle' fill={ink}>Shard B</text>
<text data-claude-text-id='yes-a-vote' x={R + 92} y='157' textAnchor='middle' fontWeight='600' fill={ink}>yes</text><text data-claude-text-id='yes-b-vote' x={R + 244} y='157' textAnchor='middle' fontWeight='600' fill={ink}>yes</text><text data-claude-text-id='yes-decides' x={c(R)} y='216' textAnchor='middle' fontSize='12' fill={ink}>logs: commit</text></g>
{crash && <g data-claude-anchor='silence'><text data-claude-text-id='no-crash' x={c(L) + 14} y='250' fontWeight='600' fill={ink}>crashes</text><text data-claude-text-id='yes-crash' x={c(R) + 14} y='250' fontWeight='600' fill={ink}>crashes</text><text data-claude-text-id='no-1' x={a(L) + 14} y='286' fontWeight='600' fill={ink}>nothing</text><text data-claude-text-id='no-2' x={a(L) + 14} y='304' fontWeight='600' fill={ink}>arrives</text><text data-claude-text-id='yes-1' x={a(R) + 14} y='286' fontWeight='600' fill={ink}>nothing</text><text data-claude-text-id='yes-2' x={a(R) + 14} y='304' fontWeight='600' fill={ink}>arrives</text></g>}
{!crash && <g data-claude-anchor='told'><text data-claude-text-id='abort-a' x={L + 100} y='261' textAnchor='middle' fontWeight='600' fill={ink}>abort</text><text data-claude-text-id='abort-b' x={L + 242} y='261' textAnchor='middle' fontWeight='600' fill={ink}>abort</text><text data-claude-text-id='commit-a' x={R + 100} y='261' textAnchor='middle' fontWeight='600' fill={ink}>commit</text><text data-claude-text-id='commit-b' x={R + 242} y='261' textAnchor='middle' fontWeight='600' fill={ink}>commit</text><text data-claude-text-id='undo' x={a(L) + 10} y='304' fill={ink}>rolls back</text><text data-claude-text-id='keep' x={a(R) + 10} y='304' fill={ink}>commits</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{crash && <span data-claude-text-id='is-crash'>Shard A can't tell which, so it keeps its locks and waits</span>}{!crash && <span data-claude-text-id='is-told'>One message settles it, and Shard A lets go of its rows</span>}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center', fontSize: 13 }}>
<span>The coordinator:</span>
<button type='button' aria-pressed={crash} style={btn(crash)} onClick={() => setCrash(true)}>It crashes</button>
<button type='button' aria-pressed={!crash} style={btn(!crash)} onClick={() => setCrash(false)}>It doesn't</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{crash && <span data-claude-text-id='say-crash'>If Shard A commits and this is the left world, half of an aborted transaction stays. If it aborts and this is the right one, half of a committed transaction is lost.</span>}
{!crash && <span data-claude-text-id='say-told'>Shard A still couldn't have guessed. In this protocol it learns the outcome only from the coordinator, so a crash there leaves it stuck.</span>}
</div>
</div>
</div>;
};
