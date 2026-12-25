const LIMIT = 0.0144;
const span = (len, share, w) => { const need = LIMIT * w / share; return need < Math.min(len, w) ? { on: need, off: len + w - need } : null; };
const paging = (len, share) => { const h = span(len, share, 60), f = span(len, share, 5); return h && f ? { on: Math.max(h.on, f.on), off: Math.min(h.off, f.off), alone: h.off } : null; };
const after = m => m < 1 ? `${Math.round(m * 60)} s` : `${m.toFixed(1)} min`;
const X = m => 232 + m * 4.2;
export default () => {
const [len, setLen] = useState(15);
const [share, setShare] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const hour = span(len, share, 60), five = span(len, share, 5), page = paging(len, share), room = page ? X(page.alone) - X(page.off) : 0;
const grey = (s, y) => s ? <rect x={X(s.on)} y={y} width={X(s.off) - X(s.on)} height='22' rx='4' fill={tint} stroke={edge} strokeWidth='1.25'/> : <text x={X(0)} y={y + 16} fontSize='12' fill={quiet}>never</text>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='The hour decides when the page starts, and the last 5 minutes when it stops' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The hour decides when the page starts, and the last 5 minutes when it stops</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Steady traffic and a 99.9% objective. A grey bar: that window's burn rate is above 14.4.</text>
<g data-claude-anchor='axis'><path d='M232 244H736' stroke={edge} strokeWidth='1.25'/>{[0, 30, 60, 90, 120].map(m => <g key={m}><path d={`M${X(m)} 244v6`} stroke={edge} strokeWidth='1.25'/><text x={X(m)} y='264' textAnchor={m === 120 ? 'end' : 'middle'} fontSize='12' fill={quiet}>{m === 0 ? '0' : `${m} min`}</text></g>)}</g>
<g data-claude-anchor='errors'><text data-claude-text-id='errors' x='24' y='92' fill={ink}>Requests failing</text><rect x={X(0)} y='76' width={X(len) - X(0)} height='22' rx='4' fill={bad} fillOpacity='0.14' stroke={bad} strokeWidth='2'/></g>
<g data-claude-anchor='hour'><text data-claude-text-id='hour' x='24' y='132' fill={ink}>The last hour, above 14.4</text>{grey(hour, 116)}</g>
<g data-claude-anchor='five'><text data-claude-text-id='five' x='24' y='172' fill={ink}>The last 5 min, above 14.4</text>{grey(five, 156)}</g>
<g data-claude-anchor='page'><text data-claude-text-id='page' x='24' y='222' fontWeight='600' fill={ink}>The page: both above</text>{page ? <g><rect x={X(page.on)} y='206' width={X(page.alone) - X(page.on)} height='22' rx='4' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray='4 3'/><rect x={X(page.on)} y='206' width={X(page.off) - X(page.on)} height='22' rx='4' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/><path d={`M${X(page.on)} 138V204M${X(page.off)} 178V204`} stroke={accent} strokeWidth='1.5' strokeDasharray='3 3'/><text x={room > 190 ? X(page.off) + 12 : X(page.alone) + 10} y='221' fontSize='12' fill={ink}>on the hour alone, still paging</text></g> : grey(null, 206)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{page ? `Pages after ${after(page.on)}, stops ${after(page.off - len)} after the errors. On the hour alone, ${after(page.alone - len)}.` : share === 0.01 ? 'No page, however long it lasts' : `No page: with ${share * 100}% failing, the hour passes 14.4 only after ${after(LIMIT * 60 / share)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, marginRight: 16, whiteSpace: 'nowrap' }}>{`Outage: ${len} min`}<input type='range' min='1' max='60' step='1' value={len} onChange={e => setLen(Number(e.target.value))} style={{ width: 160 }}/></label>
<span data-claude-text-id='failing'>Failing:</span>
<button type='button' aria-pressed={share === 1} style={btn(share === 1)} onClick={() => setShare(1)}>All</button>
<button type='button' aria-pressed={share === 0.1} style={btn(share === 0.1)} onClick={() => setShare(0.1)}>10%</button>
<button type='button' aria-pressed={share === 0.02} style={btn(share === 0.02)} onClick={() => setShare(0.02)}>2%</button>
<button type='button' aria-pressed={share === 0.01} style={btn(share === 0.01)} onClick={() => setShare(0.01)}>1%</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{page && <span data-claude-text-id='say-page'>The 5 minutes pass 14.4 first, so the page waits for the hour. After the errors, the 5-minute window empties twelve times as fast, so it ends the page.</span>}
{!page && share > 0.01 && five && <span data-claude-text-id='say-short'>The last 5 minutes are above 14.4, but over the hour this outage has spent too little of the budget to wake anyone.</span>}
{!page && share > 0.01 && !five && <span data-claude-text-id='say-blip'>Too short even for the 5-minute window.</span>}
{share === 0.01 && <span data-claude-text-id='say-slow'>1% is ten times the 0.1% the objective allows, a burn rate of 10. It never reaches 14.4, over any window.</span>}
</div>
</div>
</div>;
};
