const verdict = (ahead, gap) => ahead > gap ? 'lost' : ahead === gap ? 'tie' : 'kept';
export default () => {
const [ahead, setAhead] = useState(3);
const [gap, setGap] = useState(2);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', grid = 'var(--cds-chart-grid)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const X = ms => 98 + ms * 56, y1 = 104, y2 = 208, v = verdict(ahead, gap);
const colorA = v === 'lost' ? accent : quiet, colorB = v === 'lost' ? bad : v === 'kept' ? accent : quiet;
const fateA = v === 'lost' ? 'kept' : v === 'tie' ? 'a tie' : 'replaced', fateB = v === 'lost' ? 'lost' : v === 'tie' ? 'a tie' : 'kept';
return <div>
<svg viewBox='0 0 760 296' role='img' aria-label='A clock that runs fast can beat a write made later' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A clock that runs fast can beat a write made later</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Top: when each write really happened. Bottom: the time its node stamped on it, in milliseconds.</text>
<g data-claude-anchor='scales'>{Array.from({ length: 11 }, (_, ms) => <g key={ms}><path d={`M${X(ms)} ${y1}V${y2}`} stroke={grid}/><text x={X(ms)} y={y2 + 24} textAnchor='middle' fontSize='12' fill={quiet}>{ms}</text></g>)}<path d={`M${X(0)} ${y1}H${X(10)}M${X(0)} ${y2}H${X(10)}`} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='real' x='24' y={y1 + 4} fill={ink}>real time</text><text data-claude-text-id='stamp' x='24' y={y2 + 4} fill={ink}>stamp</text></g>
<g data-claude-anchor='write-a'><path d={`M${X(0)} ${y1}L${X(ahead)} ${y2}`} stroke={colorA} strokeWidth='2'/><circle cx={X(0)} cy={y1} r='6' fill={colorA}/><circle cx={X(ahead)} cy={y2} r='6' fill={colorA}/><text data-claude-text-id='a-writes' x={X(0)} y={y1 - 16} textAnchor='middle' fontWeight='600' fill={ink}>A writes</text><text x={X(ahead)} y={y2 + 48} textAnchor='middle' fontWeight='600' fill={ink}>{`A stamped ${ahead}: ${fateA}`}</text></g>
<g data-claude-anchor='write-b'><path d={`M${X(gap)} ${y1}V${y2}`} stroke={colorB} strokeWidth='2'/><circle cx={X(gap)} cy={y1} r='6' fill={colorB}/><circle cx={X(gap)} cy={y2} r={v === 'tie' ? 10 : 5} fill={v === 'tie' ? 'none' : colorB} stroke={colorB} strokeWidth='2'/><text data-claude-text-id='b-writes' x={X(gap)} y={y1 - 16} textAnchor='middle' fontWeight='600' fill={ink}>B writes</text><text x={X(gap)} y={y2 + 69} textAnchor='middle' fontWeight='600' fill={ink}>{`B stamped ${gap}: ${fateB}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{v === 'lost' ? `Last write wins keeps A's. B's, made ${gap} ms later, is gone with no error` : v === 'tie' ? `Both are stamped ${gap}: a tie, so the store needs another rule` : `Last write wins keeps B's, made ${gap} ms later: the right one`}</div>
<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}><span style={{ width: 232 }}>{`A's clock runs ahead by ${ahead} ms`}</span><input type='range' min='0' max='10' step='1' value={ahead} onChange={e => setAhead(Number(e.target.value))} style={{ width: 220 }}/></label>
<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap', marginTop: 8 }}><span style={{ width: 232 }}>{`B writes this much later: ${gap} ms`}</span><input type='range' min='1' max='10' step='1' value={gap} onChange={e => setGap(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{v === 'lost' && <span data-claude-text-id='say-lost'>The lines cross, so the stamps are in the wrong order. The store compares only the stamps, and tells nobody that the newer write is gone.</span>}
{v === 'tie' && <span data-claude-text-id='say-tie'>The stamps can't say which write came last, so whatever rule the store uses may pick the wrong one.</span>}
{v === 'kept' && ahead > 0 && <span data-claude-text-id='say-kept'>A's clock is still wrong, but by less than the time between the writes, so the stamps keep the right order.</span>}
{v === 'kept' && ahead === 0 && <span data-claude-text-id='say-right'>With both clocks right, the stamps are the real times, and the order is right too.</span>}
</div>
</div>
</div>;
};
