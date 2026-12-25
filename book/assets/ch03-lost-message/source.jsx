const serve = (method, notes) => method === 'POST' ? { notes: notes + 1, status: 201 } : notes > 0 ? { notes: notes - 1, status: 204 } : { notes, status: 404 };
const story = (method, lost) => { const start = method === 'POST' ? 0 : 1; const first = lost === 'request' ? { notes: start } : serve(method, start); const second = serve(method, first.notes); return { start, after: first.notes, end: second.notes, status: second.status }; };
export default () => {
const [method, setMethod] = useState('POST');
const [lost, setLost] = useState('reply');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const s = story(method, lost), L = 204, R = 484, F = 44, y1 = 124, y2 = 262;
const go = (d, end) => <path d={d} fill='none' stroke={line} strokeWidth='1.5' markerEnd={end ? 'url(#lost-arrow)' : undefined}/>;
const cross = (x, y) => <path d={`M${x - 6} ${y - 6}l12 12M${x + 6} ${y - 6}l-12 12`} fill='none' stroke={bad} strokeWidth='2.5'/>;
const shelf = (n, y) => n === 0 ? <text x='536' y={y + 20} fill={quiet}>nothing</text> : Array.from({ length: n }, (_, i) => <g key={i}><rect x={536 + i * 84} y={y} width='72' height='30' rx='8' fill={n > 1 ? accent : tint} fillOpacity={n > 1 ? 0.16 : 1} stroke={n > 1 ? accent : edge} strokeWidth={n > 1 ? 2 : 1.25}/><text x={572 + i * 84} y={y + 20} textAnchor='middle' fill={ink}>a note</text></g>);
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 376' role='img' aria-label='A timeout looks the same whether the request or the reply was lost' fontSize='13'>
<defs><marker id='lost-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A timeout looks the same whether the request or the reply was lost</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Time runs down. Until it tries again, the client sees the same silence either way.</text>
<g data-claude-anchor='client'><rect x={L - 60} y='68' width='120' height='32' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='client' x={L} y='89' textAnchor='middle' fontWeight='600' fill={ink}>Client</text></g>
<g data-claude-anchor='server'><rect x={R - 60} y='68' width='120' height='32' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='server' x={R - 0} y='89' textAnchor='middle' fontWeight='600' fill={ink}>Server</text></g>
<g data-claude-anchor='lifelines' stroke={edge} strokeWidth='1.25'><line x1={L} x2={L} y1='100' y2='360'/><line x1={R} x2={R} y1='100' y2='360'/></g>
<g data-claude-anchor='first-try'>
<text x={L + 14} y={y1 - 4} fontWeight='600' fill={ink}>{method === 'POST' ? 'POST /notes' : 'DELETE /notes/:id'}</text>
{lost === 'request' ? <g>{go(`M${L} ${y1}L${(L + R) / 2} ${y1 + F / 2}`, false)}{cross((L + R) / 2, y1 + F / 2)}<text data-claude-text-id='lost-request' x={(L + R) / 2 + 14} y={y1 + F / 2 + 20} fontWeight='600' fill={ink}>request lost</text></g>
: <g>{go(`M${L} ${y1}L${R - 2} ${y1 + F}`, true)}{go(`M${R} ${y1 + F + 4}L${(L + R) / 2} ${y1 + F * 1.5 + 4}`, false)}{cross((L + R) / 2, y1 + F * 1.5 + 4)}<text data-claude-text-id='lost-reply' x={(L + R) / 2 - 14} y={y1 + F * 1.5 + 26} textAnchor='end' fontWeight='600' fill={ink}>reply lost</text></g>}
</g>
<g data-claude-anchor='wait'><path d={`M${L - 12} ${y1}H${L - 20}V${y2 - 18}H${L - 12}`} fill='none' stroke={edge} strokeWidth='1.25'/>
<text data-claude-text-id='wait-1' x='24' y={y1 + 52} fontWeight='600' fill={ink}>No answer comes</text><text data-claude-text-id='wait-2' x='24' y={y1 + 70} fill={quiet}>it gives up waiting</text></g>
<g data-claude-anchor='retry'><text data-claude-text-id='again' x='24' y={y2 + 4} fontWeight='600' fill={ink}>Sends it again</text>
{go(`M${L} ${y2}L${R - 2} ${y2 + F}`, true)}{go(`M${R} ${y2 + F + 4}L${L + 2} ${y2 + F * 2 + 4}`, true)}
<text x={L + 14} y={y2 - 4} fontWeight='600' fill={ink}>{method === 'POST' ? 'POST /notes' : 'DELETE /notes/:id'}</text>
<text x='24' y={y2 + F * 2 + 8} fontWeight='600' fill={ink}>{`Gets ${s.status}`}</text></g>
<g data-claude-anchor='server-holds'>
<text data-claude-text-id='holds' x='564' y='89' fontWeight='600' fill={ink}>The server holds</text>
{method === 'POST' && <text data-claude-text-id='holds-none' x='536' y={y1 + 4} fontSize='12' fill={quiet}>at the start: nothing</text>}{method === 'DELETE' && <text data-claude-text-id='holds-one' x='536' y={y1 + 4} fontSize='12' fill={quiet}>at the start: a note</text>}
<text data-claude-text-id='holds-first' x='536' y={y1 + F + 14} fontSize='12' fill={quiet}>after the first try</text>{shelf(s.after, y1 + F + 24)}
<text data-claude-text-id='holds-second' x='536' y={y2 + F + 6} fontSize='12' fill={quiet}>after the second</text>{shelf(s.end, y2 + F + 16)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{method === 'POST' ? `One note asked for, ${s.end} made` : `The note is gone, and the retry gets ${s.status}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={method === 'POST'} style={btn(method === 'POST')} onClick={() => setMethod('POST')}>POST</button>
<button type='button' aria-pressed={method === 'DELETE'} style={btn(method === 'DELETE')} onClick={() => setMethod('DELETE')}>DELETE</button>
<span style={{ marginLeft: 12 }}>What got lost:</span>
<button type='button' aria-pressed={lost === 'request'} style={btn(lost === 'request')} onClick={() => setLost('request')}>The request</button>
<button type='button' aria-pressed={lost === 'reply'} style={btn(lost === 'reply')} onClick={() => setLost('reply')}>The reply</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{method === 'POST' && lost === 'reply' && <span data-claude-text-id='say-pr'>The server did the work the first time, and only its reply was lost. Sending it again did the work twice.</span>}
{method === 'POST' && lost === 'request' && <span data-claude-text-id='say-pq'>The first request never arrived, so the second did the work once. The client couldn't have known.</span>}
{method === 'DELETE' && lost === 'reply' && <span data-claude-text-id='say-dr'>The second try finds nothing to delete. The answer differs, but the server ends up the same, and that's what makes DELETE safe to repeat.</span>}
{method === 'DELETE' && lost === 'request' && <span data-claude-text-id='say-dq'>The first request never arrived, so the second one deletes the note.</span>}
</div>
</div>
</div>;
};
