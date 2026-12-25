const ROWS = [{ x: 1, y: 3 }, { x: 2, y: 3 }, { x: 3, y: 7 }, { x: 4, y: 7.5 }];
const errors = w => ROWS.map(r => ({ ...r, guess: w * r.x, error: w * r.x - r.y, part: r.x * (w * r.x - r.y) }));
const sumOf = w => errors(w).reduce((a, r) => a + r.part, 0);
const slopeOf = w => 2 / ROWS.length * sumOf(w);
const lossOf = w => errors(w).reduce((a, r) => a + r.error * r.error, 0) / ROWS.length;
const stepFrom = w => w - 0.05 * slopeOf(w);
const flat = w => Math.abs(slopeOf(w)) < 0.005;
const settle = w => flat(w) ? 2 : w;
const num = n => { const r = Math.round(Math.abs(n) * 100) / 100; return `${n < 0 && r > 0 ? '−' : ''}${r}`; };
export default () => {
const [path, setPath] = useState([1]);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const w = settle(path.at(-1)), rows = errors(w), sum = sumOf(w), slope = slopeOf(w), done = flat(w);
const X = x => 40 + x * 84, Y = y => 288 - y * 13.2, W = v => 474 + v * 71, L = l => 288 - l * 6;
const tilt = -slope * 6 / 71, reach = 38 / Math.hypot(1, tilt);
const curve = Array.from({ length: 71 }, (_, i) => i * 0.05).map((v, i) => `${i ? 'L' : 'M'}${W(v).toFixed(1)} ${L(lossOf(v)).toFixed(1)}`).join('');
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 372' role='img' aria-label='The slope adds up every error, times its feature' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The slope adds up every error, times its feature</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Left: four made-up rows and the line y = w × x. Right: the loss for every w.</text>
<g data-claude-anchor='data'><text data-claude-text-id='data' x='24' y='82' fontWeight='600' fill={ink}>The data</text>
<path d={`M${X(0)} 98V288H${X(4.4)}`} fill='none' stroke={edge} strokeWidth='1.25'/>
<path d={`M${X(0)} ${Y(0)}L${X(4.2)} ${Y(4.2 * w)}`} stroke={accent} strokeWidth='2'/>
<text x={X(0) + 12} y='112' fill={ink}>{`y = ${num(w)} × x`}</text>
{rows.map(r => <g key={r.x}><path d={`M${X(r.x)} ${Y(r.y)}V${Y(r.guess)}`} stroke={quiet} strokeWidth='1.5' strokeDasharray='3 3'/><circle cx={X(r.x)} cy={Y(r.y)} r='4.5' fill={ink}/><text x={X(r.x)} y='310' textAnchor='middle' fontSize='12' fill={ink}>{`${r.x} × ${num(r.error)}`}</text><text x={X(r.x)} y='328' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>{`= ${num(r.part)}`}</text></g>)}
<text data-claude-text-id='feature' x='24' y='310' fontSize='12' fill={quiet}>feature</text><text data-claude-text-id='error' x='24' y='328' fontSize='12' fill={quiet}>× error</text>
<text x='24' y='354' fill={ink}>{`Added up: ${num(sum)}. Times 2/n, with n = 4 rows: ${num(slope)}, the slope.`}</text></g>
<g data-claude-anchor='loss'><text data-claude-text-id='loss' x={W(0)} y='82' fontWeight='600' fill={ink}>The loss</text>
<path d={`M${W(0)} 98V288H${W(3.6)}`} fill='none' stroke={edge} strokeWidth='1.25'/><path d={curve} fill='none' stroke={quiet} strokeWidth='1.5'/>
{[0, 1, 2, 3].map(v => <text key={v} x={W(v)} y='306' textAnchor='middle' fontSize='12' fill={quiet}>{v}</text>)}<text data-claude-text-id='w' x={W(3.6)} y='306' textAnchor='end' fontWeight='600' fill={ink}>w</text>
{path.slice(0, -1).map((v, i) => <circle key={i} cx={W(v)} cy={L(lossOf(v))} r='4' fill='var(--cds-surface-1)' stroke={accent} strokeWidth='1.5'/>)}
<path d={`M${W(w) - reach} ${L(lossOf(w)) - reach * tilt}L${W(w) + reach} ${L(lossOf(w)) + reach * tilt}`} stroke={accent} strokeWidth='2'/><circle cx={W(w)} cy={L(lossOf(w))} r='6' fill={accent}/>
<text x={W(2)} y='140' textAnchor='middle' fontWeight='600' fill={ink}>{`slope at the dot: ${num(slope)}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Loss ${num(lossOf(w))}, slope ${num(slope)}: ${done ? 'the bottom, for these four rows' : `downhill is a ${slope < 0 ? 'bigger' : 'smaller'} w`}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, marginRight: 16, whiteSpace: 'nowrap' }}><span style={{ minWidth: 58 }}>{`w: ${num(w)}`}</span><input type='range' min='0' max='3.5' step='0.05' value={w} onChange={e => setPath([Number(e.target.value)])} style={{ width: 220 }}/></label>
<button type='button' disabled={done} style={btn(done)} onClick={() => setPath([...path, stepFrom(w)])}>Take a step</button>
<button type='button' disabled={path.length === 1 && w === 1} style={btn(path.length === 1 && w === 1)} onClick={() => setPath([1])}>Start again, at 1</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{done ? <span data-claude-text-id='say-flat'>The products cancel, so the slope is 0. The errors are still there: no line y = w × x goes through all four points.</span> : <span data-claude-text-id='say-step'>A step takes 0.05 times the slope off w. The steeper the slope, the longer the step, so the steps shrink near the bottom.</span>}
</div>
</div>
</div>;
};
