const ROWS = [{ x: 1.5, y: 1 }, { x: 2, y: 1.4 }, { x: 2.5, y: 1.2 }, { x: 3.5, y: 1.8 }, { x: 4.5, y: 2 }, { x: 5.5, y: 3.4 }, { x: 6.5, y: 3 }, { x: 8, y: 4.2 }];
const RATE = 0.5, MOST = 6;
const mean = list => list.reduce((s, r) => s + r.y, 0) / list.length;
const gain = (left, right) => mean(left) ** 2 * left.length + mean(right) ** 2 * right.length;
const stump = rows => rows.slice(1).map((r, i) => { const t = rows.at(i).x / 2 + r.x / 2, left = rows.filter(q => q.x <= t), right = rows.filter(q => q.x > t); return { t, low: mean(left), high: mean(right), gain: gain(left, right) }; }).reduce((a, b) => b.gain > a.gain + 1e-12 ? b : a);
const answer = (tree, x) => x <= tree.t ? tree.low : tree.high;
const model = (trees, x) => trees.reduce((s, tree) => s + RATE * answer(tree, x), mean(ROWS));
const errors = trees => ROWS.map(r => ({ x: r.x, y: r.y - model(trees, r.x) }));
const mse = trees => errors(trees).reduce((s, r) => s + r.y ** 2, 0) / ROWS.length;
const TREES = Array.from({ length: MOST + 1 }).reduce(trees => [...trees, stump(errors(trees))], []);
const two = v => (Math.round(Math.abs(v) * 100 + 1e-6) / 100).toFixed(2);
const signed = v => `${v < 0 ? '-' : '+'}${two(v)}`;
export default () => {
const [k, setK] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const trees = TREES.slice(0, k), next = TREES.at(k), left = errors(trees), X = v => 64 + (v - 0.5) * 78, Y = v => 236 - v * 36, E = v => 362 - v * 36;
const steps = (cuts, value, place) => [...cuts.map(q => q.t).sort((a, b) => a - b), 9.1].map((end, i) => `${i === 0 ? `M${X(0.5)} ` : 'V'}${place(value(end)).toFixed(1)}H${X(end).toFixed(1)}`).join(''), stepsCopy2_ = (cuts, value, place) => [...cuts.map(q => q.t).sort((a, b) => a - b), 9.1].map((end, i) => `${i === 0 ? `M${X(0.5)} ` : 'V'}${place(value(end)).toFixed(1)}H${X(end).toFixed(1)}`).join('');
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 430' role='img' aria-label='Each new tree is fitted to the errors, not to the values' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each new tree is fitted to the errors, not to the values</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The same eight points. One-question trees, learning rate 0.5; the lab uses depth 3 and 0.1.</text>
<g data-claude-anchor='model'><text data-claude-text-id='model' x='24' y='78' fontWeight='600' fill={ink}>The model so far:</text><text x='140' y='78' fill={ink}>{k === 0 ? `the mean, ${two(mean(ROWS))}, for every row` : k === 1 ? 'the mean, plus half of tree 1' : `the mean, plus half of each of ${k} trees`}</text>
{[1, 2, 3, 4].map(v => <g key={v}><path d={`M58 ${Y(v)}h6`} stroke={edge} strokeWidth='1.25'/><text x='52' y={Y(v) + 4} textAnchor='end' fontSize='12' fill={quiet}>{v}</text></g>)}
<path d='M64 92V236H736' fill='none' stroke={edge} strokeWidth='1.25'/>
{ROWS.map(r => <path key={r.x} d={`M${X(r.x)} ${Y(r.y)}V${Y(model(trees, r.x))}`} stroke={quiet} strokeWidth='1.5'/>)}
<path d={steps(trees, x => model(trees, x), Y)} fill='none' stroke={ink} strokeWidth='2'/>
{ROWS.map(r => <circle key={r.x} cx={X(r.x)} cy={Y(r.y)} r='4.5' fill={ink}/>)}</g>
<g data-claude-anchor='errors'><text data-claude-text-id='errors' x='24' y='270' fontWeight='600' fill={ink}>The errors still left, and the next tree, in blue</text>
<path d='M64 286V416' stroke={edge} strokeWidth='1.25'/><path d={`M58 ${E(0)}H736`} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='zero' x='52' y='366' textAnchor='end' fontSize='12' fill={quiet}>0</text>
{left.map(r => <path key={r.x} d={`M${X(r.x)} ${E(r.y)}V${E(0)}`} stroke={quiet} strokeWidth='1.5'/>)}
<path d={stepsCopy2_([next], x => answer(next, x), E)} fill='none' stroke={accent} strokeWidth='2.5'/>
{left.map(r => <circle key={r.x} cx={X(r.x)} cy={E(r.y)} r='4.5' fill={ink}/>)}
<text x='70' y={E(next.low) + (next.low < 0 ? 18 : -8)} fill={ink}>{signed(next.low)}</text><text x='736' y={E(next.high) + (next.high < 0 ? 18 : -8)} textAnchor='end' fill={ink}>{signed(next.high)}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{k === 0 ? `No trees yet: mean squared error ${two(mse([]))}` : `${k === 1 ? '1 tree' : `${k} trees`}: mean squared error ${two(mse([]))}, now ${two(mse(trees))}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={k === MOST} style={btn(k === MOST)} onClick={() => setK(n => Math.min(MOST, n + 1))}>Add a tree</button>
<button type='button' disabled={k === 0} style={btn(k === 0)} onClick={() => setK(n => Math.max(0, n - 1))}>Remove the last</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{`Tree ${k + 1} asks "is income at most ${next.t}?", and answers ${signed(next.low)} or ${signed(next.high)}: the mean error on each side. `}{k < MOST && <span data-claude-text-id='say-half'>Add it, and half of each blue step moves into the line above.</span>}{k === MOST && <span data-claude-text-id='say-little'>There's little left for it to fix.</span>}</div>
</div>
</div>;
};
