const DELAY = 20;
const seen = tenths => tenths >= DELAY;
const secs = tenths => `${(tenths / 10).toFixed(1)} s`;
export default () => {
const [t, setT] = useState(12);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const done = seen(t), P = 94, R = 188, H = 52;
const rec = (x, y, hot) => <rect x={x} y={y} width='140' height={H} rx='8' fill={hot ? accent : tint} fillOpacity={hot ? 0.12 : 1} stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/>;
const chip = (x, y, w, state) => <rect x={x} y={y + 8} width={w} height='36' rx='8' fill={state === 'new' ? accent : 'none'} fillOpacity='0.12' stroke={state === 'new' ? accent : edge} strokeWidth={state === 'new' ? 2 : 1.25} strokeDasharray={state === 'none' ? '4 4' : 'none'}/>;
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='About 100 bytes behind can mean 2 seconds old' fontSize='13'>
<defs><marker id='held-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>About 100 bytes behind can mean 2 seconds old</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One small write. replica2 replays its row at once, and holds its commit record for 2 seconds.</text>
<text data-claude-text-id='head-wal' x='150' y='82' fontSize='12' fill={quiet}>The WAL, two records</text><text data-claude-text-id='head-sees' x='516' y='82' fontSize='12' fill={quiet}>What a query sees</text>
<g data-claude-anchor='primary'><text data-claude-text-id='primary' x='24' y={P + 23} fontWeight='600' fill={ink}>primary</text><text data-claude-text-id='primary-role' x='24' y={P + 40} fontSize='12' fill={quiet}>takes the write</text>
{rec(150, P, false)}{rec(302, P, false)}<text data-claude-text-id='p-row' x='220' y={P + 23} textAnchor='middle' fontWeight='600' fill={ink}>new row</text><text data-claude-text-id='p-commit' x='372' y={P + 23} textAnchor='middle' fontWeight='600' fill={ink}>commit</text><text data-claude-text-id='p-row-how' x='220' y={P + 40} textAnchor='middle' fontSize='12' fill={ink}>written</text><text data-claude-text-id='p-commit-how' x='372' y={P + 40} textAnchor='middle' fontSize='12' fill={ink}>written</text>
{chip(516, P, 104, 'old')}{chip(632, P, 104, 'old')}<text data-claude-text-id='p-old' x='568' y={P + 31} textAnchor='middle' fill={ink}>older rows</text><text data-claude-text-id='p-new' x='684' y={P + 31} textAnchor='middle' fill={ink}>new row</text></g>
<g data-claude-anchor='stream'><path d={`M220 ${P + H}V${R - 2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#held-arrow)'/><path d={`M372 ${P + H}V${R - 2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#held-arrow)'/><text data-claude-text-id='stream' x='384' y={P + H + 25} fontSize='12' fill={quiet}>both sent at once</text></g>
<g data-claude-anchor='replica2'><text data-claude-text-id='replica2' x='24' y={R + 23} fontWeight='600' fill={ink}>replica2</text><text data-claude-text-id='replica2-role' x='24' y={R + 40} fontSize='12' fill={quiet}>2 seconds late</text>
{rec(150, R, false)}{rec(302, R, !done)}<text data-claude-text-id='r-row' x='220' y={R + 23} textAnchor='middle' fontWeight='600' fill={ink}>new row</text><text data-claude-text-id='r-commit' x='372' y={R + 23} textAnchor='middle' fontWeight='600' fill={ink}>commit</text><text data-claude-text-id='r-row-how' x='220' y={R + 40} textAnchor='middle' fontSize='12' fill={ink}>replayed</text><text x='372' y={R + 40} textAnchor='middle' fontSize='12' fill={ink}>{done ? 'replayed' : `held, ${secs(DELAY - t)} to go`}</text>
<path d={`M${done ? 450 : 296} ${R - 6}V${R + H + 8}`} fill='none' stroke={ink} strokeWidth='1.5'/><text data-claude-text-id='marker' x={done ? 450 : 296} y={R + H + 24} textAnchor='middle' fontSize='12' fill={ink}>replayed to here</text>
{chip(516, R, 104, 'old')}{chip(632, R, 104, done ? 'new' : 'none')}<text data-claude-text-id='r-old' x='568' y={R + 31} textAnchor='middle' fill={ink}>older rows</text>{done && <text data-claude-text-id='r-new' x='684' y={R + 31} textAnchor='middle' fontWeight='600' fill={ink}>new row</text>}{!done && <text data-claude-text-id='r-none' x='684' y={R + 31} textAnchor='middle' fill={quiet}>not yet</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{done ? '0 bytes behind, and up to date' : `The primary says about 100 bytes behind; the data is ${secs(t)} old`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Time since the commit: ${secs(t)}`}<input type='range' min='1' max='30' step='1' value={t} onChange={e => setT(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!done && <span data-claude-text-id='say-held'>replica2 has the row, but no query there sees it until its commit is replayed. The primary still counts both records, because replica2's last report came before it replayed the row.</span>}
{done && <span data-claude-text-id='say-done'>Two seconds after the commit, replica2 replays its record, and the row appears.</span>}
</div>
</div>
</div>;
};
