const walk = (way, x) => { const c = 3 * x, d = c + 1, add = (old, share) => way === 'set' ? share : old + share; let gc = 0, gd = 0, gx = 0; gc = add(gc, d); gd = add(gd, c); if (way === 'early') gx = add(gx, 3 * gc); const sent = gc; gc = add(gc, gd); if (way !== 'early') gx = add(gx, 3 * gc); return { c, d, L: c * d, first: d, second: gd, gc, gx, sent: way === 'early' ? sent : gc }; };
export default () => {
const [way, setWay] = useState('right');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const g = walk(way, 2), good = walk('right', 2), early = way === 'early', set = way === 'set', ok = way === 'right';
const box = (cx, cy, w, tone) => <rect x={cx - w / 2} y={cy - 26} width={w} height='52' rx='8' fill={tone || 'none'} fillOpacity='0.12' stroke={tone || edge} strokeWidth={tone ? 2 : 1.25}/>;
const arrow = (d, lost) => <path d={d} fill='none' stroke={lost ? bad : quiet} strokeWidth={lost ? 2 : 1.5} markerEnd={lost ? 'url(#tw-lost)' : 'url(#tw-arrow)'}/>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: on ? '5px 11px' : '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, background: 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='A value used twice adds both gradients, then passes them on' fontSize='13'>
<defs><marker id='tw-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker><marker id='tw-lost' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={bad}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A value used twice adds both gradients, then passes them on</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>c = 3 × x, d = c + 1 and L = c × d. The arrows carry gradients backward, in numbered order.</text>
<g data-claude-anchor='arrows'>{arrow('M690 204V120H590', false)}{arrow('M644 230H435', set)}{arrow('M470 120H350V204', early)}{arrow('M265 230H156', false)}
<text x='598' y='110' fill={ink}>{`1. ${g.c}, c's value`}</text><text x='540' y='220' textAnchor='middle' fill={ink}>{set ? `1. ${g.first}, d's value, then lost` : `1. ${g.first}, d's value`}</text><text x='358' y='110' fill={ink}>{early ? `3. ${g.second}, too late` : `2. ${g.second} × 1 = ${g.second}`}</text><text x='211' y='220' textAnchor='middle' fill={ink}>{`${early ? 2 : 3}. ${g.sent} × 3 = ${g.gx}`}</text></g>
<g data-claude-anchor='node-x'>{box(90, 230, 132, ok ? '' : bad)}<text data-claude-text-id='x' x='90' y='226' textAnchor='middle' fontWeight='600' fill={ink}>x = 2</text><text x='90' y='244' textAnchor='middle' fontSize='12' fill={ink}>{ok ? `∂L/∂x = ${g.gx}` : `${g.gx}, should be ${good.gx}`}</text></g>
<g data-claude-anchor='node-c'>{box(350, 230, 170, accent)}<text data-claude-text-id='c' x='350' y='226' textAnchor='middle' fontWeight='600' fill={ink}>c = 6</text><text x='350' y='244' textAnchor='middle' fontSize='12' fill={ink}>{ok ? `∂L/∂c = ${g.first} + ${g.second} = ${g.gc}` : early ? `sent ${g.sent}, then became ${g.gc}` : `${g.first}, overwritten by ${g.second}`}</text></g>
<g data-claude-anchor='node-d'>{box(530, 120, 120, '')}<text data-claude-text-id='d' x='530' y='116' textAnchor='middle' fontWeight='600' fill={ink}>d = 7</text><text data-claude-text-id='d-grad' x='530' y='134' textAnchor='middle' fontSize='12' fill={ink}>∂L/∂d = 6</text></g>
<g data-claude-anchor='node-L'>{box(690, 230, 92, '')}<text data-claude-text-id='L' x='690' y='226' textAnchor='middle' fontWeight='600' fill={ink}>L = 42</text><text data-claude-text-id='L-grad' x='690' y='244' textAnchor='middle' fontSize='12' fill={ink}>∂L/∂L = 1</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{ok ? `∂L/∂x = ${g.gx}, with both of c's gradients in it` : early ? `x gets ${g.gx}, not ${good.gx}: the ${g.second} reached c after c had passed on its ${g.sent}` : `x gets ${g.gx}, not ${good.gx}: the ${g.second} replaced the ${g.first}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={ok} style={btn(ok)} onClick={() => setWay('right')}>Both rules</button>
<button type='button' aria-pressed={early} style={btn(early)} onClick={() => setWay('early')}>c goes too early</button>
<button type='button' aria-pressed={set} style={btn(set)} onClick={() => setWay('set')}>= instead of +=</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{ok && <span data-claude-text-id='say-right'>Check it: nudge x to 2.01, and L rises to 42.39. That's 0.39 for a step of 0.01, or 39 times.</span>}
{early && <span data-claude-text-id='say-early'>c passed its gradient on before d had added its share. Nothing fails, and nothing sends the rest on to x.</span>}
{set && <span data-claude-text-id='say-set'>The order is right, but the second gradient to arrive wiped out the first. Nothing fails here either.</span>}
</div>
</div>
</div>;
};
