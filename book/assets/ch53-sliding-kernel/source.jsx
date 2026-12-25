const N = 6, KERNEL = [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]];
const outSize = (n, k, stride, pad) => Math.floor((n + 2 * pad - k) / stride) + 1;
const pixel = (r, c) => r < 0 || c < 0 || r >= N || c >= N ? 0 : c >= 3 ? 1 : 0;
const patchAt = (row, col, stride, pad) => KERNEL.map((line, i) => line.map((_, j) => pixel(row * stride - pad + i, col * stride - pad + j)));
const under = (patch, weight) => patch.reduce((sum, line, i) => sum + line.reduce((s, x, j) => s + (KERNEL.at(i).at(j) === weight ? x : 0), 0), 0);
const convolve = (stride, pad) => { const n = outSize(N, 3, stride, pad); return Array.from({ length: n * n }, (_, p) => { const row = Math.floor(p / n), col = p % n, patch = patchAt(row, col, stride, pad), plus = under(patch, 1), minus = under(patch, -1); return { p, row, col, plus, minus, value: plus - minus }; }); };
const firstEdge = (stride, pad) => convolve(stride, pad).find(o => o.value === 3).p;
export default () => {
const [s, setS] = useState({ stride: 1, pad: 0, at: firstEdge(1, 0) });
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const C = 30, X = 54, Y = 116, MID = 206, out = convolve(s.stride, s.pad), n = outSize(N, 3, s.stride, s.pad), now = out.at(s.at), ox = 616 - n * 15, oy = MID - n * 15;
const input = Array.from({ length: 64 }, (_, k) => ({ r: Math.floor(k / 8) - 1, c: k % 8 - 1 })).filter(q => s.pad === 1 || (q.r >= 0 && q.c >= 0 && q.r < N && q.c < N));
const inside = q => q.r >= 0 && q.c >= 0 && q.r < N && q.c < N;
const cell = (key, x, y, word, dark, dashed, strong) => <g key={key}><rect x={x} y={y} width={C} height={C} fill={dark ? tint : 'none'} stroke={edge} strokeWidth='1' strokeDasharray={dashed ? '3 3' : 'none'}/><text x={x + 15} y={y + 20} textAnchor='middle' fontWeight={strong ? 600 : 400} fill={dashed ? quiet : ink}>{word}</text></g>;
const mark = (x, y, size) => <rect x={x} y={y} width={size} height={size} fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='2'/>;
const choose = (stride, pad) => setS({ stride, pad, at: firstEdge(stride, pad) });
const btn = (off, on) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `1px solid ${on ? accent : edge}`, background: on ? `color-mix(in srgb, ${accent} 14%, transparent)` : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='One small kernel, slid over the picture, finds the edge' fontSize='13'>
<defs><marker id='slide-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One small kernel, slid over the picture, finds the edge</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A picture of 0s (grey) beside 1s. This kernel is chosen by hand; training learns its own.</text>
<g data-claude-anchor='input'><text x={X - 30 * s.pad} y={Y - 10 - 30 * s.pad} fontWeight='600' fill={ink}>{s.pad === 1 ? 'Input, 6 × 6, and its padding (dashed)' : 'Input, 6 × 6'}</text>{input.map(q => cell(`${q.r},${q.c}`, X + q.c * C, Y + q.r * C, pixel(q.r, q.c), pixel(q.r, q.c) === 0, !inside(q), false))}{mark(X + (now.col * s.stride - s.pad) * C, Y + (now.row * s.stride - s.pad) * C, 90)}</g>
<g data-claude-anchor='kernel'><text data-claude-text-id='kernel' x='332' y='151' fontWeight='600' fill={ink}>Kernel</text>{KERNEL.flat().map((w, k) => cell(k, 332 + k % 3 * C, 161 + Math.floor(k / 3) * C, w, false, false, false))}<text data-claude-text-id='rule' x='377' y='273' textAnchor='middle' fontSize='12' fill={quiet}>each weight times the pixel</text><text data-claude-text-id='rule-2' x='377' y='289' textAnchor='middle' fontSize='12' fill={quiet}>under it, then all added up</text></g>
<path d={`M430 ${MID}H${ox - 8}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#slide-arrow)'/>
<g data-claude-anchor='output'><text x={ox} y={oy - 10} fontWeight='600' fill={ink}>{`Output, ${n} × ${n}`}</text>{out.map(o => cell(o.p, ox + o.col * C, oy + o.row * C, o.value, false, false, o.value !== 0))}{mark(ox + now.col * C, oy + now.row * C, C)}<text x='616' y={oy + n * C + 22} textAnchor='middle' fontSize='12' fill={ink}>{`(6 + 2 × ${s.pad} - 3) // ${s.stride} + 1 = ${n} across`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Pixels under the kernel's 1s add up to ${now.plus}, under its -1s to ${now.minus}. Output: ${now.plus} - ${now.minus} = ${now.value}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={s.at === 0} style={btn(s.at === 0, false)} onClick={() => setS({ ...s, at: s.at - 1 })}>Back</button>
<button type='button' disabled={s.at === out.length - 1} style={{ ...btn(s.at === out.length - 1, false), marginRight: 16 }} onClick={() => setS({ ...s, at: s.at + 1 })}>Next</button>
<button type='button' aria-pressed={s.pad === 0} style={btn(false, s.pad === 0)} onClick={() => choose(s.stride, 0)}>Padding 0</button>
<button type='button' aria-pressed={s.pad === 1} style={{ ...btn(false, s.pad === 1), marginRight: 16 }} onClick={() => choose(s.stride, 1)}>Padding 1</button>
<button type='button' aria-pressed={s.stride === 1} style={btn(false, s.stride === 1)} onClick={() => choose(1, s.pad)}>Stride 1</button>
<button type='button' aria-pressed={s.stride === 2} style={btn(false, s.stride === 2)} onClick={() => choose(2, s.pad)}>Stride 2</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{now.value === 3 && <span data-claude-text-id='say-edge'>1s under the kernel's 1s, 0s under its -1s: this patch lies across the edge, and scores 3.</span>}
{now.value === 0 && <span data-claude-text-id='say-flat'>The pixels under the kernel's 1s and under its -1s add up to the same, so the output is 0. Nothing changes from left to right here.</span>}
{now.value === 2 && <span data-claude-text-id='say-weak'>This patch lies across the edge too, but one of its rows is padding, so it scores 2, not 3.</span>}
{now.value < 0 && <span data-claude-text-id='say-false'>On this side, the picture is all 1s right up to its border. The zeros beyond it look like a second edge, one the picture doesn't have.</span>}
</div>
</div>
</div>;
};
