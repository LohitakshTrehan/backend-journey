export default () => {
const [ch, setCh] = useState(23);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const badge = (x, y, n) => <g><circle cx={x} cy={y} r='11' fill={n === ch ? accent : page} stroke={n === ch ? accent : edge} strokeWidth='1.25'/><text x={x} y={y + 4} textAnchor='middle' fontSize='12' fontWeight='600' fill={n === ch ? page : ink}>{n}</text></g>;
const hot = (x, y, w, h) => <rect x={x} y={y} width={w} height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>;
const box = (x, y, w, h, n) => <g><rect x={x} y={y} width={w} height={h} rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{n === ch && hot(x, y, w, h)}</g>;
const row = (y, n) => <g>{n === ch && hot(170, y - 14, 218, 28)}{badge(186, y, n)}</g>;
const group = (y, h) => <g><rect x='148' y={y} width='580' height={h} rx='10' fill={page} stroke='none'/><rect x='148' y={y} width='580' height={h} rx='10' fill={ch === 20 ? accent : 'none'} fillOpacity='0.12' stroke={ch === 23 || ch === 20 ? accent : line} strokeWidth={ch === 23 || ch === 20 ? 2 : 1.25} strokeDasharray='6 4'/></g>;
const go = d => <path d={d} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#p3-arrow)'/>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 456' role='img' aria-label='One data system, and the chapter that explains each part' fontSize='13'>
<defs><marker id='p3-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One data system, and the chapter that explains each part</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two groups of three nodes. Blue is what the chapter picked below explains.</text>
<g data-claude-anchor='papers'><rect x='132' y='68' width='612' height='368' rx='10' fill={tint} stroke={ch === 24 ? accent : 'none'} strokeWidth='2'/>{badge(166, 90, 24)}<text data-claude-text-id='papers' x='186' y='94' fontWeight='600' fill={ink}>six papers on whole systems built from these parts</text></g>
<g data-claude-anchor='go'>{box(24, 108, 92, 64, 15)}{badge(46, 130, 15)}<text data-claude-text-id='go' x='66' y='134' fontWeight='600' fill={ink}>Go</text><text data-claude-text-id='go-2' x='38' y='160' fontSize='12' fill={ink}>in every lab</text></g>
<g data-claude-anchor='group-one'>{group(110, 214)}{badge(180, 132, 20)}<text data-claude-text-id='half' x='200' y='136' fill={ink}>half of the keys</text>{badge(450, 132, 23)}<text data-claude-text-id='agree' x='470' y='136' fill={ink}>three nodes agree on one log</text></g>
<g data-claude-anchor='client'>{box(24, 206, 92, 48, 0)}<text data-claude-text-id='client' x='70' y='235' textAnchor='middle' fontWeight='600' fill={ink}>Client</text>{go('M116 230H162')}{go('M70 254V380H146')}</g>
<g data-claude-anchor='leader'>{box(164, 152, 230, 158, 0)}<text data-claude-text-id='leader' x='180' y='174' fontWeight='600' fill={ink}>The leader</text>
{row(198, 18)}<text data-claude-text-id='bytes' x='206' y='202' fill={ink}>the bytes it sends</text>{row(228, 17)}<text data-claude-text-id='shape' x='206' y='232' fill={ink}>the shape of its data</text>{row(258, 21)}<text data-claude-text-id='transactions' x='206' y='262' fill={ink}>transactions</text>{row(288, 16)}<text data-claude-text-id='storage' x='206' y='292' fill={ink}>the storage engine's log</text></g>
<g data-claude-anchor='replication'>{box(588, 152, 124, 64, 19)}{box(588, 246, 124, 64, 19)}<text data-claude-text-id='follower-1' x='650' y='189' textAnchor='middle' fontWeight='600' fill={ink}>Follower</text><text data-claude-text-id='follower-2' x='650' y='283' textAnchor='middle' fontWeight='600' fill={ink}>Follower</text>{go('M394 184H586')}{badge(420, 168, 19)}<text data-claude-text-id='ship' x='440' y='172' fill={ink}>its log, sent on</text></g>
<g data-claude-anchor='network'>{ch === 22 && hot(404, 216, 172, 44)}{badge(420, 236, 22)}<text data-claude-text-id='lost' x='440' y='234' fontSize='12' fill={ink}>lost messages,</text><text data-claude-text-id='clocks' x='440' y='251' fontSize='12' fill={ink}>clocks that disagree</text><path d='M394 278H478M474 286l6-16M484 286l6-16' fill='none' stroke={ch === 22 ? accent : line} strokeWidth={ch === 22 ? 2 : 1.5}/>{ch === 22 ? <path d='M487 278H586' fill='none' stroke={accent} strokeWidth='2' markerEnd='url(#p3-arrow)'/> : go('M487 278H586')}</g>
<g data-claude-anchor='group-two'>{group(338, 84)}{badge(180, 362, 20)}<text data-claude-text-id='other-half' x='200' y='366' fill={ink}>the other half of the keys</text><text data-claude-text-id='own-log' x='200' y='392' fill={ink}>its own leader, its own log</text>
{box(424, 362, 72, 36, 19)}{box(536, 362, 72, 36, 0)}{box(640, 362, 72, 36, 19)}<text data-claude-text-id='f3' x='460' y='384' textAnchor='middle' fontSize='12' fill={ink}>follower</text><text data-claude-text-id='l2' x='572' y='384' textAnchor='middle' fontSize='12' fill={ink}>leader</text><text data-claude-text-id='f4' x='676' y='384' textAnchor='middle' fontSize='12' fill={ink}>follower</text>{go('M536 380H498')}{go('M608 380H638')}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{ch === 15 && <span data-claude-text-id='is-15'>15. Go is the language of every lab in this part</span>}{ch === 16 && <span data-claude-text-id='is-16'>16. The storage engine turns writes into files that survive a crash</span>}{ch === 17 && <span data-claude-text-id='is-17'>17. The shape of the data decides which calls are cheap</span>}{ch === 18 && <span data-claude-text-id='is-18'>18. Old and new code must be able to read each other's bytes</span>}{ch === 19 && <span data-claude-text-id='is-19'>19. Followers apply the leader's log, each a little behind</span>}{ch === 20 && <span data-claude-text-id='is-20'>20. Each group holds only some of the keys</span>}{ch === 21 && <span data-claude-text-id='is-21'>21. Two requests that change the same data mustn't mix</span>}{ch === 22 && <span data-claude-text-id='is-22'>22. A silent node may be slow, cut off or dead</span>}{ch === 23 && <span data-claude-text-id='is-23'>23. Three copies, one log: they agree even when a node is cut off</span>}{ch === 24 && <span data-claude-text-id='is-24'>24. Six papers show the parts working together</span>}</div>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: ch === 15 ? 0.45 : 1 }} disabled={ch === 15} onClick={() => setCh(n => Math.max(15, n - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: ch === 24 ? 0.45 : 1 }} disabled={ch === 24} onClick={() => setCh(n => Math.min(24, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{ch === 15 && <span data-claude-text-id='say-15'>You port one endpoint of the notes app to it, and meet the goroutines and locks the later labs use.</span>}
{ch === 16 && <span data-claude-text-id='say-16'>It starts with a log that is only ever added to. Watch that log: Chapter 19 sends one to other nodes, and Chapter 23 makes them agree on one.</span>}
{ch === 17 && <span data-claude-text-id='say-17'>You store one small app as tables, as documents and as wide rows, and count what each call costs.</span>}
{ch === 18 && <span data-claude-text-id='say-18'>You take a protobuf message apart byte by byte, then change its schema without breaking the clients that have the old one.</span>}
{ch === 19 && <span data-claude-text-id='say-19'>The log is Chapter 16's write-ahead log, and one log means one order. You measure how far behind each follower is.</span>}
{ch === 20 && <span data-claude-text-id='say-20'>So there are now two logs, and no order between them. The hard part is adding a node without moving most of the keys.</span>}
{ch === 21 && <span data-claude-text-id='say-21'>You make five such bugs happen in Postgres, fix each one, and learn what each isolation level and each lock prevents.</span>}
{ch === 22 && <span data-claude-text-id='say-22'>No timeout can tell which. So a lock hands out a fencing token, a number that only grows, and the storage refuses a holder that wakes up late.</span>}
{ch === 23 && <span data-claude-text-id='say-23'>An entry counts once a majority has stored it. Its place in the log is a number that only grows, so storage can use it to refuse a client whose lock has run out.</span>}
{ch === 24 && <span data-claude-text-id='say-24'>Bigtable joins Chapter 16's storage engine to Chapter 20's key ranges, and Chubby is a lock service on consensus, as in Chapter 23. Dynamo does without a leader.</span>}
</div>
</div>
</div>;
};
