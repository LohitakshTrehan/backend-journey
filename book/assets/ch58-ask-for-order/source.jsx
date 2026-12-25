const orderOf = (arm, writer, reader) => !arm || (writer && reader) ? [1, 2, 3, 4] : writer ? [4, 1, 2, 3] : reader ? [2, 3, 4, 1] : [4, 2, 3, 1];
const flagSeen = order => order.indexOf(2) < order.indexOf(3) ? 1 : 0;
const messageSeen = order => order.indexOf(1) < order.indexOf(4) ? 42 : 0;
export default () => {
const [arm, setArm] = useState(true);
const [writer, setWriter] = useState(false);
const [reader, setReader] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const order = orderOf(arm, writer, reader), message = messageSeen(order), missed = message === 0, Y = row => [106, 154, 230, 278].at(row);
const effect = n => n === 1 ? (missed && !writer ? 'message = 42, too late' : 'message = 42') : n === 2 ? 'flag = 1' : n === 3 ? `read flag: ${flagSeen(order)}` : missed ? (writer ? 'read message: 0, too early' : 'read message: 0, the old value') : 'read message: 42';
const asked = on => !arm ? 'x86 keeps it in order' : on ? 'asks for order' : 'doesn\'t ask for order';
const box = (x, y, w, hot) => <rect x={x} y={y} width={w} height='36' rx='8' fill={hot ? hot : 'none'} fillOpacity='0.12' stroke={hot ? hot : edge} strokeWidth={hot ? 2 : 1.25}/>;
const btn = (o, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='On ARM, a flag can be seen before its message, unless both sides ask for order' fontSize='13'>
<defs><marker id='order-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>On ARM, a flag can be seen before its message, unless both sides ask for order</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Message and flag start at 0. Left: the order in the code. Right: one order in which they can take effect.</text>
<g data-claude-anchor='writer'><text data-claude-text-id='writer' x='24' y='94' fontWeight='600' fill={ink}>The writer</text><text x='100' y='94' fill={quiet}>{asked(writer)}</text>{box(24, Y(0), 220, '')}<text data-claude-text-id='w1' x='40' y={Y(0) + 23} fill={ink}>1 · message = 42</text>{box(24, Y(1), 220, '')}<text data-claude-text-id='w2' x='40' y={Y(1) + 23} fill={ink}>2 · flag = 1</text></g>
<g data-claude-anchor='reader'><text data-claude-text-id='reader' x='24' y='218' fontWeight='600' fill={ink}>The reader</text><text x='104' y='218' fill={quiet}>{asked(reader)}</text>{box(24, Y(2), 220, '')}<text data-claude-text-id='r3' x='40' y={Y(2) + 23} fill={ink}>3 · read flag</text>{box(24, Y(3), 220, '')}<text data-claude-text-id='r4' x='40' y={Y(3) + 23} fill={ink}>4 · read message</text></g>
<g data-claude-anchor='lines'>{order.map((n, row) => <path key={n} d={`M246 ${Y(n - 1) + 18}L474 ${Y(row) + 18}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#order-arrow)'/>)}</g>
<g data-claude-anchor='effect'><text data-claude-text-id='effect' x='476' y='94' fontWeight='600' fill={ink}>What takes effect, first to last</text>{order.map((n, row) => <g key={n}>{box(476, Y(row), 260, n === 4 ? (missed ? bad : accent) : '')}<text x='492' y={Y(row) + 23} fontWeight={n === 4 ? 600 : 400} fill={ink}>{`${n} · ${effect(n)}`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`The reader sees the flag but not the message: ${missed ? 'possible' : 'never'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!arm} style={btn(!arm, false)} onClick={() => setArm(false)}>x86</button>
<button type='button' aria-pressed={arm} style={btn(arm, false)} onClick={() => setArm(true)}>ARM</button>
<button type='button' aria-pressed={arm && writer} disabled={!arm} style={{ ...btn(arm && writer, !arm), marginLeft: 12 }} onClick={() => setWriter(on => !on)}>The writer asks for order</button>
<button type='button' aria-pressed={arm && reader} disabled={!arm} style={btn(arm && reader, !arm)} onClick={() => setReader(on => !on)}>The reader asks for order</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!arm && <span data-claude-text-id='say-x86'>x86 keeps each core's writes in order, and its reads in order, without being asked. That's the processor alone: Java's compiler may still swap plain reads and writes.</span>}
{arm && !writer && !reader && <span data-claude-text-id='say-neither'>Both cores swapped their two steps here: the message was written late and read early. Either swap alone is enough to miss it.</span>}
{arm && writer && !reader && <span data-claude-text-id='say-writer'>The writer's two steps now stay in order. But the reader's core may still read the message early, before it's written, and the flag late.</span>}
{arm && !writer && reader && <span data-claude-text-id='say-reader'>The reader's two steps now stay in order. But the writer's core may still let the flag out before the message.</span>}
{arm && writer && reader && <span data-claude-text-id='say-both'>Neither side can swap its steps now. However the two mix, a reader that sees the flag sees the message too.</span>}
</div>
</div>
</div>;
};
