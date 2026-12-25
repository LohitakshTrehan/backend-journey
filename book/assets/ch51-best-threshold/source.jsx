const ROWS = [{ x: 1.5, y: 1 }, { x: 2, y: 1.4 }, { x: 2.5, y: 1.2 }, { x: 3.5, y: 1.8 }, { x: 4.5, y: 2 }, { x: 5.5, y: 3.4 }, { x: 6.5, y: 3 }, { x: 8, y: 4.2 }];
const sum = list => list.reduce((s, r) => s + r.y, 0);
const mean = list => sum(list) / list.length;
const misses = list => list.reduce((s, r) => s + (r.y - mean(list)) ** 2, 0);
const splitAt = t => { const left = ROWS.filter(r => r.x <= t), right = ROWS.filter(r => r.x > t); return { t, left, right, after: misses(left) + misses(right), gain: sum(left) ** 2 / left.length + sum(right) ** 2 / right.length - sum(ROWS) ** 2 / ROWS.length }; };
const SPLITS = ROWS.slice(1).map((r, i) => splitAt(ROWS.at(i).x / 2 + r.x / 2));
const BEST = SPLITS.reduce((a, b) => b.gain > a.gain ? b : a);
const two = v => (Math.round(v * 100 + 1e-6) / 100).toFixed(2);
export default () => {
const [i, setI] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const now = SPLITS.at(i), X = v => 64 + (v - 0.5) * 78, Y = v => 250 - v * 36, base = 384, ml = mean(now.left), mr = mean(now.right);
const sums = list => `${list.length} ${list.length === 1 ? 'row sums' : 'rows sum'} to ${sum(list).toFixed(1)}`;
return <div>
<svg viewBox='0 0 760 410' role='img' aria-label='The best threshold is the one that leaves the smallest errors' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The best threshold is the one that leaves the smallest errors</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Eight made-up neighborhoods. Each side predicts its own mean, and a stick is one point's error.</text>
<g data-claude-anchor='points'><text data-claude-text-id='points' x='24' y='82' fontWeight='600' fill={ink}>House value ($100,000s), by income ($10,000s)</text>
{[1, 2, 3, 4].map(v => <g key={v}><path d={`M58 ${Y(v)}h6`} stroke={edge} strokeWidth='1.25'/><text x='52' y={Y(v) + 4} textAnchor='end' fontSize='12' fill={quiet}>{v}</text></g>)}
<path d='M64 92V250H736' fill='none' stroke={edge} strokeWidth='1.25'/>
{ROWS.map(r => <path key={r.x} d={`M${X(r.x)} ${Y(r.y)}V${Y(r.x <= now.t ? ml : mr)}`} stroke={quiet} strokeWidth='1.5'/>)}
<path d={`M64 ${Y(ml)}H${X(now.t)}M${X(now.t)} ${Y(mr)}H736`} fill='none' stroke={ink} strokeWidth='2'/>
<path d={`M${X(now.t)} 92V250`} stroke={accent} strokeWidth='2' strokeDasharray='5 4'/>
{ROWS.map(r => <circle key={r.x} cx={X(r.x)} cy={Y(r.y)} r='5' fill={ink}/>)}
<text x='70' y={Y(ml) - 8} fill={ink}>{`mean ${two(ml)}`}</text><text x='736' y={Y(mr) - 8} textAnchor='end' fill={ink}>{`mean ${two(mr)}`}</text></g>
<g data-claude-anchor='gains'><text data-claude-text-id='gains' x='24' y='300' fontWeight='600' fill={ink}>Gain: how much squared error each threshold removes</text>
{SPLITS.map((s, k) => <g key={s.t}><rect x={X(s.t) - 14} y={base - s.gain * 7} width='28' height={s.gain * 7} fill={k === i ? accent : tint} stroke={k === i ? accent : edge} strokeWidth='1.25'/><text x={X(s.t)} y={base - s.gain * 7 - 6} textAnchor='middle' fontSize='12' fontWeight={k === i ? 600 : 400} fill={ink}>{two(s.gain)}</text><text x={X(s.t)} y='268' textAnchor='middle' fontSize='12' fontWeight={k === i ? 600 : 400} fill={k === i ? ink : quiet}>{s.t}</text></g>)}
<path d={`M64 ${base}H736`} stroke={edge} strokeWidth='1.25'/></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Is income at most ${now.t}? Squared error ${two(misses(ROWS))} with no split, ${two(now.after)} with this one: gain ${two(now.gain)}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}><span style={{ minWidth: 100 }}>{`Threshold: ${now.t}`}</span><input type='range' min='0' max='6' step='1' value={i} onChange={e => setI(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{`On the left ${sums(now.left)}, on the right ${sums(now.right)}: ${sum(now.left).toFixed(1)}²/${now.left.length} + ${sum(now.right).toFixed(1)}²/${now.right.length} - ${sum(ROWS).toFixed(0)}²/8 = ${two(now.gain)}. `}
{now === BEST && <span data-claude-text-id='say-best'>No other threshold here gains as much, so this one is kept.</span>}
{now !== BEST && <span>{`A threshold of ${BEST.t} gains more, so this one isn't kept.`}</span>}</div>
</div>
</div>;
};
