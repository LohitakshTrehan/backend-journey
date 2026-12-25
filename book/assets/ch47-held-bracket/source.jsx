const PIECES = ['Write to ', '[EMA', 'IL_1]', ' by Friday [2', ']', '.'];
const SENT = ['Write to ', '', 'ada@example.com', ' by Friday [2', ']', '.'];
const HELD = ['', '[EMA', '', '', '', ''];
const COLS = [{ x: 112, w: 88 }, { x: 208, w: 72 }, { x: 288, w: 144 }, { x: 440, w: 100 }, { x: 548, w: 90 }, { x: 646, w: 90 }];
const sent = hold => hold ? SENT : PIECES;
const screen = (k, hold) => sent(hold).slice(0, k).join('');
export default () => {
const [k, setK] = useState(6);
const [hold, setHold] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const broken = !hold && k > 1, dim = i => i < k ? 1 : 0.25;
const cell = (i, y, word, tone) => { const c = COLS.at(i); return <g key={`${y}-${i}`} opacity={dim(i)}><rect x={c.x} y={y} width={c.w} height='36' rx='8' fill={tone || 'none'} fillOpacity={tone ? 0.14 : 1} stroke={tone || edge} strokeWidth={tone ? 2 : 1.25}/><text x={c.x + c.w / 2} y={y + 23} textAnchor='middle' fontWeight={tone ? 600 : 400} fill={ink}>{word.trim()}</text></g>; };
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const head = k === 0 ? 'Nothing has arrived yet' : k === 1 ? 'On the page so far: Write to' : !hold ? (k === 2 ? '[EMA goes out as it is' : 'The user sees [EMAIL_1]: never restored') : k === 2 ? '[EMA waits: it could still become a placeholder' : k === 3 ? 'The placeholder is whole, so the address goes out' : k === 4 ? '[2 goes out at once: it can\'t become a placeholder' : 'The user sees the address, and never a placeholder';
return <div>
<svg viewBox='0 0 760 346' role='img' aria-label='Hold back a bracket until you know what it is' fontSize='13'>
<defs><marker id='hold-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Hold back a bracket until you know what it is</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The hosted model wrote [EMAIL_1]. One column for each piece it streams, in the order they arrive.</text>
<g fill={ink}><text data-claude-text-id='r-in' x='24' y='101'>Arrives</text><text data-claude-text-id='r-held' x='24' y='153'>Held back</text><text data-claude-text-id='r-out' x='24' y='205'>Sent on</text><text data-claude-text-id='r-screen' x='24' y='273' fontWeight='600'>On the page</text></g>
<g data-claude-anchor='arrives'>{PIECES.map((p, i) => cell(i, 78, p, null))}</g>
<g data-claude-anchor='held'>{hold && HELD.map((p, i) => p ? cell(i, 130, p, accent) : null)}{!hold && <text data-claude-text-id='no-hold' x='112' y='153' fill={quiet}>nothing: each piece goes straight on</text>}</g>
{hold && <g data-claude-anchor='joined' opacity={dim(2)} fill='none' stroke={quiet} strokeWidth='1.5'><path d='M280 148H320V180' markerEnd='url(#hold-arrow)'/><path d='M388 114V180' markerEnd='url(#hold-arrow)'/></g>}
<g data-claude-anchor='sent'>{sent(hold).map((p, i) => p ? cell(i, 182, p, hold ? (i === 2 ? accent : null) : i === 1 || i === 2 ? bad : null) : null)}</g>
<g data-claude-anchor='screen'><rect x='112' y='246' width='624' height='44' rx='8' fill={broken ? bad : 'none'} fillOpacity='0.12' stroke={broken ? bad : edge} strokeWidth={broken ? 2 : 1.25}/><text x='128' y='273' fontSize='15' fill={ink}>{screen(k, hold)}</text></g>
<text data-claude-text-id='list' x='24' y='322' fontSize='12' fill={quiet}>Your server keeps the list: [EMAIL_1] is ada@example.com. The hosted model never gets the address.</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{head}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={k === 0} style={btn(false, k === 0)} onClick={() => setK(0)}>From the start</button>
<button type='button' disabled={k === 0} style={btn(false, k === 0)} onClick={() => setK(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={k === 6} style={btn(false, k === 6)} onClick={() => setK(n => Math.min(6, n + 1))}>Next</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' aria-pressed={hold} style={btn(hold, false)} onClick={() => setHold(true)}>Hold back a bracket</button>
<button type='button' aria-pressed={!hold} style={btn(!hold, false)} onClick={() => setHold(false)}>Send each piece at once</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{k < 2 && <span data-claude-text-id='say-start'>Press Next to let the next piece arrive.</span>}
{hold && k === 2 && <span data-claude-text-id='say-held'>Half a placeholder isn't on the list, so there's nothing to swap it for yet. One more piece will tell.</span>}
{hold && k === 3 && <span data-claude-text-id='say-whole'>[EMA and IL_1] make one name on the list, and the address goes out in its place.</span>}
{hold && k === 4 && <span data-claude-text-id='say-cite'>This bracket opens a citation. Holding it back would only slow the answer down.</span>}
{hold && k > 4 && <span data-claude-text-id='say-end'>Only [EMA had to wait, and only for one piece. Everything else was sent on at once.</span>}
{!hold && k === 2 && <span data-claude-text-id='say-loose'>Half a placeholder isn't on the list, so nothing is swapped, and it's on the page already.</span>}
{!hold && k > 2 && <span data-claude-text-id='say-broken'>Each piece was looked up by itself, and neither half is on the list.</span>}
</div>
</div>
</div>;
};
