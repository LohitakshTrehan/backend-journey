const ORDERS = [{ id: 'right', button: 'Quiet, rate, retry', layers: ['quiet', 'rate', 'retry'] }, { id: 'rate', button: 'Rate, quiet, retry', layers: ['rate', 'quiet', 'retry'] }, { id: 'retry', button: 'Quiet, retry, rate', layers: ['quiet', 'retry', 'rate'] }];
const CASES = [{ id: 'night', button: 'Arrives at 23:00' }, { id: 'flaky', button: 'The first try fails' }];
const run = (layers, kind) => {
let token = 1, tries = 0;
const rows = [];
const row = label => rows.push({ label, cells: [], token: 1 });
const note = (at, say, tone, dot) => { rows.at(-1).cells.push({ at, say, tone, dot }); rows.at(-1).token = token; };
const call = (i, hour) => {
if (i === layers.length) { tries += 1; const ok = kind === 'night' || tries > 1; note('channel', ok ? 'sent' : 'fails', ok ? 'sent' : 'bad'); return ok ? 'sent' : 'failed'; }
if (layers.at(i) === 'quiet') { if (hour === 23) { note('quiet', 'held until 07:00', 'stop'); return 'held'; } note('quiet', 'passes it on'); return call(i + 1, hour); }
if (layers.at(i) === 'rate') { if (token === 0) { note('rate', 'no token: dropped', 'bad', 'empty'); return 'dropped'; } token = 0; note('rate', 'takes the token', '', 'full'); return call(i + 1, hour); }
note('retry', 'passes it on');
let got = call(i + 1, hour);
for (let n = 2; n <= 3 && got === 'failed'; n += 1) { row(`Try ${n}`); note('retry', 'tries again'); got = call(i + 1, hour); }
return got;
};
row(kind === 'night' ? '23:00' : 'Try 1');
let end = call(0, kind === 'night' ? 23 : 12);
if (end === 'held') { row('08:00'); end = call(0, 8); }
return { rows, end };
};
export default () => {
const [id, setId] = useState('rate');
const [kind, setKind] = useState('night');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const order = ORDERS.find(o => o.id === id), { rows, end } = run(order.layers, kind), X = i => 92 + i * 165, Y = r => 112 + r * 68;
const at = name => name === 'channel' ? 3 : order.layers.indexOf(name), title = name => name === 'quiet' ? 'Quiet hours' : name === 'rate' ? 'Rate limit' : 'Retry';
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const cell = (c, y) => { const x = X(at(c.at)) + 6, red = c.tone === 'bad', stop = c.tone === 'stop'; return <g key={c.at}><rect x={x} y={y} width='137' height='42' rx='8' fill={page}/><rect x={x} y={y} width='137' height='42' rx='8' fill={red ? bad : stop ? tint : 'none'} fillOpacity={red ? 0.12 : 1} stroke={red ? bad : edge} strokeWidth={red ? 2 : 1.25}/>{c.dot && <circle cx={x + 13} cy={y + 21} r='5' fill={c.dot === 'full' ? accent : 'none'} stroke={c.dot === 'full' ? accent : bad} strokeWidth='1.5'/>}<text x={c.dot ? x + 23 : x + 68.5} y={y + 25} textAnchor={c.dot ? 'start' : 'middle'} fontSize='12' fontWeight={c.tone ? 600 : 400} fill={ink}>{c.say}</text></g>; };
const path = (r, k) => { const y = Y(k) + 21, i = at(r.cells.at(0).at); return <g key={k}>{i === 0 ? <path d={`M66 ${y}H${X(0) + 5}`} markerEnd='url(#layer-arrow)'/> : <path d={`M${X(i) + 74.5} ${y - 47}V${y - 22}`} markerEnd='url(#layer-arrow)'/>}{r.cells.slice(1).map(c => <path key={c.at} d={`M${X(at(c.at) - 1) + 143} ${y}H${X(at(c.at)) + 5}`} markerEnd='url(#layer-arrow)'/>)}</g>; };
const spare = (r, k) => r.cells.some(c => c.at === 'rate') ? null : <text key={k} x={X(at('rate')) + 74.5} y={Y(k) + 25} textAnchor='middle' fontSize='12' fill={ink}>{r.token === 1 ? 'the token stays' : 'not asked again'}</text>;
return <div>
<svg viewBox='0 0 760 266' role='img' aria-label='The same three layers, and only one order is right' fontSize='13'>
<defs><marker id='layer-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The same three layers, and only one order is right</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A message enters at the left, and each layer calls the next. The dot is the user's one token for the day.</text>
<g data-claude-anchor='layers'>{order.layers.map((name, i) => <g key={name}><rect x={X(i)} y='74' width='149' height='168' rx='10' fill={tint} stroke={name === 'rate' ? accent : 'none'} strokeWidth='2'/><text x={X(i) + 74.5} y='98' textAnchor='middle' fontWeight='600' fill={ink}>{title(name)}</text></g>)}<rect x={X(3)} y='74' width='149' height='168' rx='10' fill={tint}/><text data-claude-text-id='channel' x={X(3) + 74.5} y='98' textAnchor='middle' fontWeight='600' fill={ink}>Channel</text></g>
<g data-claude-anchor='trips'>{rows.map((r, k) => <g key={k}><text x='24' y={Y(k) + 25} fontWeight='600' fill={ink}>{r.label}</text>{r.cells.map(c => cell(c, Y(k)))}{spare(r, k)}</g>)}</g>
<g data-claude-anchor='calls' fill='none' stroke={quiet} strokeWidth='1.5'>{rows.map(path)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{kind === 'night' ? end === 'sent' ? 'Held at 23:00, and sent at 08:00 for its one token' : 'Held at 23:00, then dropped at 08:00: its token was already spent' : end === 'sent' ? 'Sent on the second try, for one token' : 'Dropped on the second try: the first had taken the token'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}><span data-claude-text-id='order' style={{ width: 64 }}>Order</span>{ORDERS.map(o => <button key={o.id} type='button' aria-pressed={o.id === id} style={btn(o.id === id)} onClick={() => setId(o.id)}>{o.button}</button>)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}><span data-claude-text-id='case' style={{ width: 64 }}>Message</span>{CASES.map(c => <button key={c.id} type='button' aria-pressed={c.id === kind} style={btn(c.id === kind)} onClick={() => setKind(c.id)}>{c.button}</button>)}</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'rate' && kind === 'night' && <span data-claude-text-id='say-rate-night'>The message took the token on its way in, and only then was it held. By 08:00 a whole new token hasn't built up, so the same message is refused.</span>}
{id === 'rate' && kind === 'flaky' && <span data-claude-text-id='say-rate-flaky'>Nothing goes wrong here, because the rate limit is still outside the retry. Choose Arrives at 23:00 to see what does.</span>}
{id === 'right' && kind === 'night' && <span data-claude-text-id='say-right-night'>Quiet hours stops the message before the rate limit sees it, so the token is still there in the morning.</span>}
{id === 'right' && kind === 'flaky' && <span data-claude-text-id='say-right-flaky'>The rate limit is outside the retry, so it's asked once, however many tries follow.</span>}
{id === 'retry' && kind === 'night' && <span data-claude-text-id='say-retry-night'>Nothing goes wrong here, because quiet hours still come before the rate limit. Choose The first try fails to see what does.</span>}
{id === 'retry' && kind === 'flaky' && <span data-claude-text-id='say-retry-flaky'>Every try goes back through the rate limit. The first one took the only token and failed, so the second is refused.</span>}
</div>
</div>
</div>;
};
