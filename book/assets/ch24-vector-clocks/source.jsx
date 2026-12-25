const has = (r, item) => r.cart.includes(item);
const covers = (a, b) => a.x >= b.x && a.y >= b.y;
const tick = (clock, who) => who === 'x' ? { ...clock, x: clock.x + 1 } : { ...clock, y: clock.y + 1 };
const change = (r, who, cart) => ({ cart, clock: tick(r.clock, who) });
const first = () => ({ x: { cart: ['milk'], clock: { x: 1, y: 0 } }, y: { cart: ['milk'], clock: { x: 1, y: 0 } }, met: '', back: false });
const eggs = s => ({ ...s, x: change(s.x, 'x', [...s.x.cart, 'eggs']), met: '', back: false });
const bread = s => ({ ...s, y: change(s.y, 'y', [...s.y.cart, 'bread']), met: '', back: false });
const noMilk = s => ({ ...s, y: change(s.y, 'y', s.y.cart.filter(i => i !== 'milk')), met: '', back: false });
const compare = s => { const a = covers(s.x.clock, s.y.clock), b = covers(s.y.clock, s.x.clock); return a && b ? 'same' : a ? 'x' : b ? 'y' : 'both'; };
const meet = s => { const c = compare(s); if (c === 'same') return s; if (c !== 'both') { const r = c === 'x' ? s.x : s.y; return { x: r, y: r, met: c, back: false }; } const most = { x: Math.max(s.x.clock.x, s.y.clock.x), y: Math.max(s.x.clock.y, s.y.clock.y) }; const r = { cart: [...new Set([...s.x.cart, ...s.y.cart])], clock: tick(most, 'x') }; return { x: r, y: r, met: 'both', back: has(s.x, 'milk') !== has(s.y, 'milk') }; };
const say = clock => `[X ${clock.x}, Y ${clock.y}]`;
const versus = (a, b) => a > b ? 'X is ahead' : a < b ? 'Y is ahead' : 'equal';
export default () => {
const [s, setS] = useState(() => bread(eggs(first())));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const c = compare(s), fresh = s.met === '' && c === 'same';
const L = 24, R = 480, W = 256;
const item = (name, i, x) => <g key={name}><rect x={x + 16 + i * 76} y='116' width='68' height='32' rx='8' fill={page} stroke={edge} strokeWidth='1.25'/><text x={x + 50 + i * 76} y='137' textAnchor='middle' fill={ink}>{name}</text></g>;
const cell = (x, y, n, ahead) => <g><rect x={x} y={y} width='56' height='36' rx='8' fill={ahead ? accent : page} fillOpacity={ahead ? 0.14 : 1} stroke={ahead ? accent : edge} strokeWidth={ahead ? 2 : 1.25}/><text x={x + 28} y={y + 23} textAnchor='middle' fontWeight='600' fill={ink}>{n}</text></g>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 296' role='img' aria-label='If neither clock covers the other, both carts are kept' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>If neither clock covers the other, both carts are kept</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A clock has one counter per replica. A replica that changes the cart adds one to its own. Blue is the larger of two.</text>
<g data-claude-anchor='replicas'><rect x={L} y='72' width={W} height='200' rx='10' fill='none' stroke={edge} strokeWidth='1.25'/><rect x={R} y='72' width={W} height='200' rx='10' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='rx' x={L + 16} y='98' fontWeight='600' fill={ink}>Replica X's cart</text><text data-claude-text-id='ry' x={R + 16} y='98' fontWeight='600' fill={ink}>Replica Y's cart</text></g>
<g data-claude-anchor='carts'>{s.x.cart.map((n, i) => item(n, i, L))}{s.y.cart.map((n, i) => item(n, i, R))}{s.y.cart.length === 0 && <text data-claude-text-id='y-empty' x={R + 16} y='137' fill={quiet}>empty</text>}{s.x.cart.length === 0 && <text data-claude-text-id='x-empty' x={L + 16} y='137' fill={quiet}>empty</text>}</g>
<g data-claude-anchor='clocks'><text data-claude-text-id='cx-l' x={L + 16} y='195' fill={ink}>X's counter</text><text data-claude-text-id='cy-l' x={L + 16} y='239' fill={ink}>Y's counter</text><text data-claude-text-id='cx-r' x={R + 88} y='195' fill={ink}>X's counter</text><text data-claude-text-id='cy-r' x={R + 88} y='239' fill={ink}>Y's counter</text>
{cell(L + W - 72, 172, s.x.clock.x, s.x.clock.x > s.y.clock.x)}{cell(L + W - 72, 216, s.x.clock.y, s.x.clock.y > s.y.clock.y)}{cell(R + 16, 172, s.y.clock.x, s.y.clock.x > s.x.clock.x)}{cell(R + 16, 216, s.y.clock.y, s.y.clock.y > s.x.clock.y)}
<text x='380' y='195' textAnchor='middle' fill={ink}>{versus(s.x.clock.x, s.y.clock.x)}</text><text x='380' y='239' textAnchor='middle' fill={ink}>{versus(s.x.clock.y, s.y.clock.y)}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{c === 'both' ? 'Neither cart came after the other: they are concurrent' : c === 'same' ? `Both replicas hold the same version, ${say(s.x.clock)}` : `Replica ${c === 'x' ? 'X' : 'Y'}'s cart came after the other: its clock covers it`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={has(s.x, 'eggs')} style={btn(has(s.x, 'eggs'))} onClick={() => setS(eggs)}>X adds eggs</button>
<button type='button' disabled={has(s.y, 'bread')} style={btn(has(s.y, 'bread'))} onClick={() => setS(bread)}>Y adds bread</button>
<button type='button' disabled={!has(s.y, 'milk')} style={btn(!has(s.y, 'milk'))} onClick={() => setS(noMilk)}>Y removes milk</button>
<button type='button' disabled={c === 'same'} style={{ ...btn(c === 'same'), marginLeft: 12 }} onClick={() => setS(meet)}>They meet</button>
<button type='button' disabled={fresh} style={btn(fresh)} onClick={() => setS(first())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{c === 'both' && <span data-claude-text-id='say-both'>Each clock is ahead in one counter, so neither replica had seen what the other changed. Dropping either cart would lose its changes.</span>}
{(c === 'x' || c === 'y') && <span data-claude-text-id='say-one'>Every counter in its clock is at least the other's, so it was made from the older cart and can replace it.</span>}
{fresh && <span data-claude-text-id='say-fresh'>Both replicas start from the same cart, which X wrote. Change one side, or both, before they meet.</span>}
{c === 'same' && (s.met === 'x' || s.met === 'y') && <span data-claude-text-id='say-took'>One clock covered the other, so the newer cart replaced the older. Nothing had to be merged.</span>}
{c === 'same' && s.met === 'both' && !s.back && <span data-claude-text-id='say-merged'>The next read got both carts. The app merged them, keeping every item, and wrote the result through X. The new clock covers both old ones.</span>}
{c === 'same' && s.met === 'both' && s.back && <span data-claude-text-id='say-back'>The next read got both carts. The app kept every item in either, and wrote the result through X. So the milk that Y removed is back.</span>}
</div>
</div>
</div>;
};
