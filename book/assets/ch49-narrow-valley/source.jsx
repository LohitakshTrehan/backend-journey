const RATES = [0.1, 0.5, 0.9, 0.99, 1.05];
const RAW = { cx: 392, x0: 24, x1: 488, start: { flat: -5, steep: 1 }, ratio: 25 };
const BOWL = { cx: 624, x0: 512, x1: 736, start: { flat: -1, steep: 1 }, ratio: 1 };
const keep = (rate, share) => 1 - 2 * rate * share;
const stepsNeeded = (rate, ratio) => { const big = Math.max(Math.abs(keep(rate, 1)), Math.abs(keep(rate, 1 / ratio))); return big >= 1 ? null : big < 0.01 ? 1 : Math.ceil(Math.log(0.01) / Math.log(big)); };
const walk = (rate, v, n) => Array.from({ length: n + 1 }, (_, k) => ({ flat: v.start.flat * keep(rate, 1 / v.ratio) ** k, steep: v.start.steep * keep(rate, 1) ** k }));
const UNIT = 70, CY = 206, Y0 = 96, Y1 = 316;
const place = (v, p) => ({ x: v.cx + p.flat * UNIT, y: CY - p.steep * UNIT });
const inside = (v, q) => q.x >= v.x0 && q.x <= v.x1 && q.y >= Y0 && q.y <= Y1;
const drawn = (rate, v) => { const pts = walk(rate, v, 20).map(p => place(v, p)), out = pts.findIndex(q => !inside(v, q)); if (out < 0) return { dots: pts, exit: null }; const a = pts.at(out - 1), b = pts.at(out), t = b.y < Y0 ? (Y0 - a.y) / (b.y - a.y) : (Y1 - a.y) / (b.y - a.y); return { dots: pts.slice(0, out), exit: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } }; };
const ring = (v, size) => { const w = Math.sqrt(v.ratio); let on = false; return Array.from({ length: 241 }, (_, i) => i * Math.PI / 120).map(a => { const q = place(v, { flat: size * w * Math.cos(a), steep: size * Math.sin(a) }), ok = inside(v, q), mark = ok ? `${on ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}` : ''; on = ok; return mark; }).join(''); };
const count = n => n === 1 ? '1 step' : `${n} steps`;
export default () => {
const [rate, setRate] = useState(0.9);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const raw = stepsNeeded(rate, 25), bowl = stepsNeeded(rate, 1), lost = raw === null, color = lost ? bad : accent;
const rings = v => { const full = Math.hypot(v.start.flat / Math.sqrt(v.ratio), v.start.steep); return [0.25, 0.5, 0.75, 1].map(s => <path key={s} d={ring(v, full * s)} fill='none' stroke={edge} strokeWidth='1.25'/>); };
const panel = v => { const d = drawn(rate, v), all = d.exit ? [...d.dots, d.exit] : d.dots; return <g><rect x={v.x0} y={Y0} width={v.x1 - v.x0} height={Y1 - Y0} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>{rings(v)}<path d={`M${v.cx - 6} ${CY}h12M${v.cx} ${CY - 6}v12`} stroke={ink} strokeWidth='2'/><polyline points={all.map(q => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')} fill='none' stroke={color} strokeWidth='1.5'/>{d.dots.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={i ? 3 : 5} fill={i ? 'var(--cds-surface-1)' : color} stroke={color} strokeWidth='1.5'/>)}</g>; };
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 348' role='img' aria-label='One learning rate has to suit the steep direction and the flat one' fontSize='13'>
<defs><marker id='valley-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One learning rate has to suit the steep direction and the flat one</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Seen from above: rings join weights of equal loss, the cross is the best, and the filled dot is the start.</text>
<g data-claude-anchor='valley'><text data-claude-text-id='valley' x='24' y='84' fontWeight='600' fill={ink}>A narrow valley: 25 times as steep one way</text>{panel(RAW)}
<path d='M330 334H378' stroke={quiet} strokeWidth='1.5' markerStart='url(#valley-arrow)' markerEnd='url(#valley-arrow)'/><text data-claude-text-id='flat' x='488' y='338' textAnchor='end' fontSize='12' fill={ink}>the flat direction</text>
<path d='M364 68V91' stroke={quiet} strokeWidth='1.5' markerStart='url(#valley-arrow)' markerEnd='url(#valley-arrow)'/><text data-claude-text-id='steep' x='488' y='84' textAnchor='end' fontSize='12' fill={ink}>the steep direction</text></g>
<g data-claude-anchor='bowl'><text data-claude-text-id='bowl' x='512' y='84' fontWeight='600' fill={ink}>A round bowl</text>{panel(BOWL)}</g>
<text x='24' y='338' fontWeight='600' fill={lost ? bad : ink}>{lost ? 'diverges' : count(raw)}</text><text x='512' y='338' fontWeight='600' fill={lost ? bad : ink}>{lost ? 'diverges' : count(bowl)}</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{lost ? `At ${rate} of the edge, both diverge` : `At ${rate} of the edge: ${count(raw)} in the valley, ${bowl} in the bowl`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<span data-claude-text-id='rate'>Learning rate, as a share of the edge:</span>
{RATES.map(r => <button key={r} type='button' aria-pressed={r === rate} style={btn(r === rate)} onClick={() => setRate(r)}>{r}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{rate === 0.1 && <span data-claude-text-id='say-01'>In the valley, the steep direction is done in 21 steps, and the flat one creeps along its floor. </span>}
{rate === 0.5 && <span data-claude-text-id='say-05'>The steep direction lands in one step. Then the flat one creeps on alone, keeping 96% of its distance at every step. </span>}
{rate === 0.9 && <span data-claude-text-id='say-09'>The steep direction overshoots and zigzags in. The flat one still keeps 93% of its distance at every step. </span>}
{rate === 0.99 && <span data-claude-text-id='say-099'>Now the steep direction is the slow one: it overshoots by 98% of the distance it had. The bowl is no better, since both its directions do that. </span>}
{rate === 1.05 && <span data-claude-text-id='say-105'>The steep direction ends each step 10% farther off, on the other side, however flat the other one is. In the bowl, both directions do.</span>}
{!lost && <span data-claude-text-id='say-count'>Steps are counted until both directions have covered 99% of the way, and up to 20 are drawn.</span>}
</div>
</div>
</div>;
};
