const X = [[1, 2, 6], [0, 5, 1], [5, 5, 8]];
const total = list => list.reduce((a, b) => a + b, 0);
const mean = list => total(list) / list.length;
const turned = t => [0, 1, 2].map(j => t.map(r => r.at(j)));
const WAYS = [
{ id: 'cols', button: 'Column means, (3,)', name: 'Column means', code: 'X.mean(axis=0)', nums: turned(X).map(mean), stands: false, note: 'no axis for rows, so it holds one number per column', end: 'Right: each column loses its own mean, and adds up to 0' },
{ id: 'rows', button: 'Row means, (3,)', name: 'Row means', code: 'X.mean(axis=-1)', nums: X.map(mean), stands: false, note: 'no axis for rows, so NumPy reads one number per column', end: 'Wrong, and no error: the result\'s rows add up to −2, −5 and 7, not 0' },
{ id: 'kept', button: 'Row means, (3, 1)', name: 'Row means', code: 'X.mean(axis=-1, keepdims=True)', nums: X.map(mean), stands: true, note: 'one number per row, and the 1 stretches over the columns', end: 'Right: each row loses its own mean, and adds up to 0' }];
const spread = way => X.map((r, i) => r.map((_, j) => way.nums.at(way.stands ? i : j)));
const result = way => { const s = spread(way); return X.map((r, i) => r.map((v, j) => v - s.at(i).at(j))); };
const num = n => n < 0 ? `−${-n}` : `${n}`;
export default () => {
const [id, setId] = useState('rows');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const way = WAYS.find(w => w.id === id), out = result(way), byCol = id === 'cols', wrong = id === 'rows';
const real = (i, j) => way.stands ? j === 0 : i === 0;
const cell = (x, i, j, v, kind) => <g key={`${i}${j}`}><rect x={x + j * 52 + 2} y={96 + i * 38 + 2} width='48' height='34' rx='6' fill={kind === 'real' ? accent : 'none'} fillOpacity='0.14' stroke={kind === 'real' ? accent : edge} strokeWidth={kind === 'real' ? 2 : 1.25} strokeDasharray={kind === 'copy' ? '4 3' : undefined}/><text x={x + j * 52 + 26} y={96 + i * 38 + 24} textAnchor='middle' fontWeight={kind === 'real' ? 600 : 400} fill={kind === 'copy' ? quiet : ink}>{num(v)}</text></g>;
const grid = (x, t, kind) => t.map((r, i) => r.map((v, j) => cell(x, i, j, v, kind(i, j))));
const box = (x, y, v) => <g><rect x={x} y={y} width='44' height='26' rx='6' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray={v === null ? '4 3' : undefined}/><text x={x + 22} y={y + 18} textAnchor='middle' fill={ink}>{v === null ? '' : v}</text></g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='The shape decides which numbers meet, not what you meant' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The shape decides which numbers meet, not what you meant</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Dashed cells are repeats: NumPy fills out the smaller shape to match. The table is made up.</text>
<g data-claude-anchor='table'><text data-claude-text-id='table' x='26' y='86' fontWeight='600' fill={ink}>X, the table</text>{grid(24, X, () => 'plain')}</g>
<text data-claude-text-id='minus' x='204' y='158' textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>−</text>
<g data-claude-anchor='means'><text x='230' y='86' fontWeight='600' fill={ink}>{way.name}</text>{grid(228, spread(way), (i, j) => real(i, j) ? 'real' : 'copy')}<text x='230' y='232' fontSize='12' fill={quiet}>{way.code}</text></g>
<text data-claude-text-id='equals' x='408' y='158' textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>=</text>
<g data-claude-anchor='result'><text data-claude-text-id='result' x='434' y='86' fontWeight='600' fill={ink}>The result</text>{grid(432, out, () => 'plain')}
{byCol && turned(out).map((c, j) => <text key={j} x={458 + j * 52} y='232' textAnchor='middle' fill={ink}>{num(total(c))}</text>)}{byCol && <text data-claude-text-id='sums-col' x='600' y='232' fill={quiet}>each column, added up</text>}
{!byCol && out.map((r, i) => <text key={i} x='600' y={120 + i * 38} fontWeight={wrong ? 600 : 400} fill={wrong ? bad : ink}>{`adds up to ${num(total(r))}`}</text>)}</g>
<g data-claude-anchor='shapes'><text data-claude-text-id='shapes' x='26' y='270' fontWeight='600' fill={ink}>The shapes</text><text data-claude-text-id='axis-rows' x='162' y='270' textAnchor='middle' fontSize='12' fill={quiet}>rows</text><text data-claude-text-id='axis-cols' x='222' y='270' textAnchor='middle' fontSize='12' fill={quiet}>columns</text>
<text data-claude-text-id='shape-x' x='26' y='297' fill={ink}>X</text>{box(140, 279, 3)}{box(200, 279, 3)}
<text x='26' y='329' fill={ink}>{way.name}</text>{box(140, 311, way.stands ? 3 : null)}{box(200, 311, way.stands ? 1 : 3)}<text x='262' y='329' fill={ink}>{way.note}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{way.end}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WAYS.map(w => <button key={w.id} type='button' aria-pressed={w.id === id} style={btn(w.id === id)} onClick={() => setId(w.id)}>{w.button}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'cols' && <span data-claude-text-id='say-cols'>Shapes line up from the right, so the one axis of (3,) meets the columns. One number per column is just what a column mean is.</span>}
{id === 'rows' && <span data-claude-text-id='say-rows'>These three belong to rows, but the shape (3,) can't say so. A square table hides it: with 1,000 rows and 3 columns, the same line would raise an error.</span>}
{id === 'kept' && <span data-claude-text-id='say-kept'>The same three numbers, standing up. keepdims=True leaves an axis of length 1 where the columns were, so each number stays with its row.</span>}
</div>
</div>
</div>;
};
