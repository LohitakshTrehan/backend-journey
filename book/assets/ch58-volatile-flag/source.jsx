export default () => {
const [safe, setSafe] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const box = (x, y, hot) => <rect x={x} y={y} width='236' height='48' rx='8' fill={hot ? hot : 'none'} fillOpacity='0.12' stroke={hot ? hot : edge} strokeWidth={hot ? 2 : 1.25}/>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 396' role='img' aria-label='One volatile flag also carries the message written before it' fontSize='13'>
<defs><marker id='hb-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker><marker id='hb-arrow-hot' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One volatile flag also carries the message written before it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>An arrow means that the first action happens-before the second. The message starts at 0.</text>
<text data-claude-text-id='producer' x='24' y='88' fontWeight='600' fill={ink}>The producer</text><text data-claude-text-id='consumer' x='460' y='88' fontWeight='600' fill={ink}>The consumer</text>
<g data-claude-anchor='writes'>{box(24, 104, '')}<text data-claude-text-id='write-message' x='40' y='133' fill={ink}>writes message = 42</text>{box(24, 212, '')}<text data-claude-text-id='write-flag' x='40' y='241' fill={ink}>writes flag = true</text></g>
<g data-claude-anchor='reads'>{box(460, 212, '')}<text data-claude-text-id='read-flag' x='476' y='241' fill={ink}>reads flag, and sees true</text>{box(460, 320, safe ? accent : bad)}{safe && <text data-claude-text-id='read-42' x='476' y='349' fontWeight='600' fill={ink}>reads message: 42, always</text>}{!safe && <text data-claude-text-id='read-0' x='476' y='349' fontWeight='600' fill={ink}>reads message: 42, or still 0</text>}</g>
<g data-claude-anchor='program-order' fill='none' stroke={quiet} strokeWidth='1.5'><path d='M142 152V210' markerEnd='url(#hb-arrow)'/><path d='M578 260V318' markerEnd='url(#hb-arrow)'/></g>
<text data-claude-text-id='po-1' x='154' y='186' fill={quiet}>program order</text><text data-claude-text-id='po-2' x='590' y='294' fill={quiet}>program order</text>
{safe && <g data-claude-anchor='volatile-chain'><path d='M260 236H458' fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#hb-arrow)'/><text data-claude-text-id='volatile-edge' x='359' y='226' textAnchor='middle' fill={quiet}>volatile write, then read</text><path d='M260 128H718a10 10 0 0 1 10 10V334a10 10 0 0 1 -10 10H700' fill='none' stroke={accent} strokeWidth='2' strokeDasharray='6 5' markerEnd='url(#hb-arrow-hot)'/><text data-claude-text-id='so' x='276' y='118' fill={ink}>so the message's write happens-before its read</text></g>}
{!safe && <g data-claude-anchor='races'><path d='M260 236H460' fill='none' stroke={bad} strokeWidth='1.5' strokeDasharray='2 5'/><text data-claude-text-id='race-flag' x='360' y='226' textAnchor='middle' fill={bad}>data race: no order</text><path d='M260 128H718a10 10 0 0 1 10 10V334a10 10 0 0 1 -10 10H696' fill='none' stroke={bad} strokeWidth='1.5' strokeDasharray='2 5'/><text data-claude-text-id='race-message' x='276' y='118' fill={bad}>data race: no order</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{safe ? 'If the consumer sees true, the message is 42' : 'Even if the consumer sees true, the message may still be 0'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={safe} style={btn(safe)} onClick={() => setSafe(true)}>The flag is volatile</button>
<button type='button' aria-pressed={!safe} style={btn(!safe)} onClick={() => setSafe(false)}>The flag is plain</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{safe && <span data-claude-text-id='say-volatile'>Three grey arrows, end to end, make the blue one. The message itself is a plain field: only the flag is volatile. A read that comes too early sees false, and doesn't wait.</span>}
{!safe && <span data-claude-text-id='say-plain'>Each thread still has its own order, but nothing joins the two threads, so neither the flag nor the message has an arrow across.</span>}
</div>
</div>
</div>;
};
