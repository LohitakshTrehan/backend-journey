const PATHS = { ok: ['log', 'json', 'router', 'handler', 'store', 'resp', 'a1', 'a2', 'a3', 'a4', 's', 'a5'], title: ['log', 'json', 'router', 'handler', 'resp', 'a1', 'a2', 'a3', 'a4', 'a5'], bad: ['log', 'json', 'err', 'resp', 'a1', 'a2', 'je', 'ex'], nope: ['log', 'json', 'router', 'nf', 'resp', 'a1', 'a2', 'a3', 'nm', 'nx'], down: ['log', 'json', 'router', 'handler', 'store', 'err', 'resp', 'a1', 'a2', 'a3', 'a4', 's', 'th', 'ex'] };
export default () => {
const [mode, setMode] = useState('');
const W = 104, H = 56, rowA = 112, rowB = 262, c1 = 72, c2 = 194, c3 = 316, c4 = 438, c5 = 560, c6 = 682, eW = 130, eC = 290;
const edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)';
const path = mode === 'ok' ? PATHS.ok : mode === 'title' ? PATHS.title : mode === 'bad' ? PATHS.bad : mode === 'nope' ? PATHS.nope : mode === 'down' ? PATHS.down : [];
const on = k => path.includes(k);
const dim = k => ({ opacity: mode === '' || on(k) ? 1 : 0.25, transition: 'opacity 0.3s ease' });
const box = (cx, cy, w, k) => <rect x={cx - w / 2} y={cy - H / 2} width={w} height={H} rx='8' fill={on(k) ? accent : 'none'} fillOpacity={on(k) ? 0.12 : 1} stroke={on(k) ? accent : edge} strokeWidth={on(k) ? 2 : 1.25}/>;
const way = (k, d, both) => <path d={d} style={dim(k)} fill='none' stroke={on(k) ? accent : line} strokeWidth={on(k) ? 2.5 : 1.5} markerStart={both ? (on(k) ? 'url(#pipe-arrow-on)' : 'url(#pipe-arrow)') : undefined} markerEnd={on(k) ? 'url(#pipe-arrow-on)' : 'url(#pipe-arrow)'}/>;
const across = (a, b) => `M${a + W / 2} ${rowA}H${b - W / 2}`;
const pick = m => setMode(v => v === m ? '' : m);
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='Every request starts down the same path, and whatever throws has one exit' fontSize='13'>
<defs><marker id='pipe-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='pipe-arrow-on' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='20' y='28' fontSize='15' fontWeight='600' fill={ink}>Every request starts down the same path, and whatever throws has one exit</text>
<text data-claude-text-id='subtitle' x='20' y='48' fill={quiet}>What app.mjs builds in this chapter. The top row runs in the order you register it.</text>
<g data-claude-anchor='connectors'>{way('a1', across(c1, c2), false)}{way('a2', across(c2, c3), false)}{way('a3', across(c3, c4), false)}{way('a4', across(c4, c5), false)}{way('a5', across(c5, c6), false)}
{way('je', `M300 ${rowA + H / 2}V${rowB - H / 2}`, false)}{way('nm', `M${c4} ${rowA + H / 2}V${rowB - H / 2}`, false)}{way('s', `M${c5 + 12} ${rowA + H / 2}V${rowB - H / 2}`, true)}{way('th', `M530 ${rowA + H / 2}V198H336V${rowB - H / 2}`, false)}{way('ex', `M${eC} ${rowB + H / 2}V312H${c6}V${rowA + H / 2}`, false)}{way('nx', `M${c4} ${rowB + H / 2}V312H${c6}V${rowA + H / 2}`, false)}</g>
<g data-claude-anchor='step-request'>{box(c1, rowA, W, 'req')}<text data-claude-text-id='request-name' x={c1} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>Request</text><text data-claude-text-id='request-line' x={c1} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>from the client</text></g>
<g data-claude-anchor='step-logging' style={dim('log')}>{box(c2, rowA, W, 'log')}<text data-claude-text-id='logging-name' x={c2} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>Logging</text><text data-claude-text-id='logging-line' x={c2} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>starts a timer</text></g>
<g data-claude-anchor='step-parser' style={dim('json')}>{box(c3, rowA, W, 'json')}<text data-claude-text-id='parser-name' x={c3} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>JSON parser</text><text data-claude-text-id='parser-line' x={c3} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>sets req.body</text></g>
<g data-claude-anchor='step-router' style={dim('router')}>{box(c4, rowA, W, 'router')}<text data-claude-text-id='router-name' x={c4} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>Router</text><text data-claude-text-id='router-line' x={c4} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>matches a path</text></g>
<g data-claude-anchor='step-handler' style={dim('handler')}>{box(c5, rowA, W, 'handler')}<text data-claude-text-id='handler-name' x={c5} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>Handler</text><text data-claude-text-id='handler-line' x={c5} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>validates, acts</text></g>
<g data-claude-anchor='step-response' style={dim('resp')}>{box(c6, rowA, W, 'resp')}<text data-claude-text-id='response-name' x={c6} y={rowA - 3} textAnchor='middle' fontWeight='600' fill={ink}>Response</text><text data-claude-text-id='response-line' x={c6} y={rowA + 15} textAnchor='middle' fontSize='12' fill={quiet}>status and JSON</text></g>
<g data-claude-anchor='step-error' style={dim('err')}>{box(eC, rowB, eW, 'err')}<text data-claude-text-id='error-name' x={eC} y={rowB - 3} textAnchor='middle' fontWeight='600' fill={ink}>Error handler</text><text data-claude-text-id='error-line' x={eC} y={rowB + 15} textAnchor='middle' fontSize='12' fill={quiet}>answers 400 or 500</text></g>
<g data-claude-anchor='step-404' style={dim('nf')}>{box(c4, rowB, W, 'nf')}<text data-claude-text-id='notfound-name' x={c4} y={rowB - 3} textAnchor='middle' fontWeight='600' fill={ink}>404 handler</text><text data-claude-text-id='notfound-line' x={c4} y={rowB + 15} textAnchor='middle' fontSize='12' fill={quiet}>answers 404</text></g>
<g data-claude-anchor='step-store' style={dim('store')}>{box(c5, rowB, W, 'store')}<text data-claude-text-id='store-name' x={c5} y={rowB - 3} textAnchor='middle' fontWeight='600' fill={ink}>Store</text><text data-claude-text-id='store-line' x={c5} y={rowB + 15} textAnchor='middle' fontSize='12' fill={quiet}>memory, for now</text></g>
<text data-claude-text-id='label-throw' x='292' y='178' textAnchor='end' fontSize='12' fill={quiet}>bad JSON</text>
<text data-claude-text-id='label-late' x='484' y='192' textAnchor='middle' fontSize='12' fill={quiet}>a throw</text>
<text data-claude-text-id='label-nomatch' x={c4 + 8} y='168' fontSize='12' fill={quiet}>no match</text>
<text data-claude-text-id='label-store' x={c5 + 20} y='192' fontSize='12' fill={quiet}>reads, writes</text>
</svg>
<div style={{ padding: '4px 18px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{mode === '' && <span data-claude-text-id='is-all'>Pick a request, and follow it to its answer</span>}
{mode === 'ok' && <span data-claude-text-id='is-ok'>200, with the notes</span>}
{mode === 'title' && <span data-claude-text-id='is-title'>400 invalid_request, from the handler itself</span>}
{mode === 'bad' && <span data-claude-text-id='is-bad'>400 invalid_json, from the error handler</span>}
{mode === 'nope' && <span data-claude-text-id='is-nope'>404 not_found, from the 404 handler</span>}
{mode === 'down' && <span data-claude-text-id='is-down'>500 internal, from the error handler</span>}
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
<button type='button' aria-pressed={mode === 'ok'} style={btn(mode === 'ok')} onClick={() => pick('ok')}>GET /notes</button>
<button type='button' aria-pressed={mode === 'title'} style={btn(mode === 'title')} onClick={() => pick('title')}>POST, title: 42</button>
<button type='button' aria-pressed={mode === 'bad'} style={btn(mode === 'bad')} onClick={() => pick('bad')}>POST, broken JSON</button>
<button type='button' aria-pressed={mode === 'nope'} style={btn(mode === 'nope')} onClick={() => pick('nope')}>GET /nope</button>
<button type='button' aria-pressed={mode === 'down'} style={btn(mode === 'down')} onClick={() => pick('down')}>GET /notes, store fails</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{mode === '' && <span data-claude-text-id='say-all'>Left to right, one function at a time. Each one answers, or passes the request on.</span>}
{mode === 'ok' && <span data-claude-text-id='say-ok'>Logging starts its timer and passes the request on. The parser finds no body, the router finds the route, and the handler asks the store. The error handler never runs.</span>}
{mode === 'title' && <span data-claude-text-id='say-title'>The body is valid JSON, so nothing throws. The handler's own check finds a title that isn't a string, and answers before it reaches the store.</span>}
{mode === 'bad' && <span data-claude-text-id='say-bad'>The parser throws, so Express skips the router, the handler and the 404 handler, and calls the error handler. The store is never touched.</span>}
{mode === 'nope' && <span data-claude-text-id='say-nope'>No route matches, so the request falls through to the next function in line, the 404 handler.</span>}
{mode === 'down' && <span data-claude-text-id='say-down'>The handler waits for the store, and the store throws. Express 5 catches that and calls the error handler. The client learns only that something failed, and the log gets the details.</span>}
</div>
</div>
</div>;
};
