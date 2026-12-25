const OURS = 2, KEPT = { mean: 2, variance: 1 }, MOMENTUM = 0.1, DARK = [0, 1, 1], BRIGHT = [3, 4, 3];
const stats = xs => { const mean = xs.reduce((a, b) => a + b, 0) / xs.length, squares = xs.reduce((a, x) => a + (x - mean) ** 2, 0); return { mean, variance: squares / xs.length, unbiased: squares / (xs.length - 1) }; };
const norm = (training, neighbors) => { const batch = stats([OURS, ...neighbors]), use = training ? batch : KEPT, move = (old, seen) => training ? (1 - MOMENTUM) * old + MOMENTUM * seen : old; return { mean: use.mean, sd: Math.sqrt(use.variance), after: (OURS - use.mean) / Math.sqrt(use.variance), kept: { mean: move(KEPT.mean, batch.mean), variance: move(KEPT.variance, batch.unbiased) } }; };
const signed = v => Math.abs(v) < 0.005 ? '0' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
const stack = xs => xs.map((x, i) => ({ x, up: xs.slice(0, i).filter(y => y === x).length }));
export default () => {
const [training, setTraining] = useState(true), [bright, setBright] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const dark = norm(training, DARK), light = norm(training, BRIGHT), now = bright ? light : dark, other = bright ? dark : light;
const X = v => 208 + v * 120, Z = v => 448 + v * 120, same = Math.abs(now.after - other.after) < 0.005;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `1px solid ${on ? accent : edge}`, background: on ? `color-mix(in srgb, ${accent} 14%, transparent)` : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 392' role='img' aria-label='In training mode, the answer for an image depends on its neighbors' fontSize='13'>
<defs><marker id='bn-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>In training mode, an image's number depends on its neighbors</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One channel, one made-up number for each image of a batch of four. The learned scale and shift are left out.</text>
<g data-claude-anchor='before'><text data-claude-text-id='before' x='24' y='146' fontWeight='600' fill={ink}>Before</text><path d={`M${X(-0.2)} 150H${X(4.2)}`} stroke={edge} strokeWidth='1.25'/>{[0, 1, 2, 3, 4].map(v => <text key={v} x={X(v)} y='170' textAnchor='middle' fontSize='12' fill={quiet}>{v}</text>)}
<path d={`M${X(now.mean)} 96V150`} stroke={ink} strokeWidth='1.5' strokeDasharray='4 4'/><text x={X(now.mean)} y='88' textAnchor='middle' fill={ink}>{training ? `the batch's mean, ${now.mean}` : `the running mean, ${now.mean.toFixed(1)}`}</text>
{stack(bright ? BRIGHT : DARK).map((d, i) => <g key={i}><circle cx={X(d.x)} cy={138 - d.up * 20} r='8' fill={page}/><circle cx={X(d.x)} cy={138 - d.up * 20} r='8' fill={tint} stroke={quiet} strokeWidth='1.25'/></g>)}<circle cx={X(OURS)} cy='138' r='9' fill={accent}/><text data-claude-text-id='ours' x={X(OURS) + 16} y='142' fontWeight='600' fill={ink}>our image</text></g>
<g data-claude-anchor='rule'><text x='24' y='210' fill={ink}>{`minus the mean, ${now.mean}`}</text><text data-claude-text-id='rule-2' x='24' y='228' fill={ink}>divided by the standard</text><text x='24' y='246' fill={ink}>{`deviation, ${now.sd.toFixed(2)}`}</text></g>
{!same && <g data-claude-anchor='other-batch'><path d={`M${X(OURS)} 178L${Z(other.after)} 288`} fill='none' stroke={accent} strokeWidth='1.5' strokeDasharray='4 4' opacity='0.6'/><circle cx={Z(other.after)} cy='300' r='8' fill={page} stroke={accent} strokeWidth='1.5' strokeDasharray='3 3'/><text x={Z(other.after)} y='278' dx={other.after < 0 ? -16 : 16} textAnchor={other.after < 0 ? 'end' : 'start'} fontSize='12' fill={quiet}>{`beside ${bright ? 'dark' : 'bright'} ones`}</text></g>}
<g data-claude-anchor='after'><text data-claude-text-id='after' x='24' y='308' fontWeight='600' fill={ink}>After</text><path d={`M${Z(-2.2)} 312H${Z(2.2)}`} stroke={edge} strokeWidth='1.25'/>{[-2, -1, 0, 1, 2].map(v => <text key={v} x={Z(v)} y='332' textAnchor='middle' fontSize='12' fill={quiet}>{v}</text>)}<path d={`M${X(OURS)} 178L${Z(now.after)} 288`} fill='none' stroke={accent} strokeWidth='2' markerEnd='url(#bn-arrow)'/><circle cx={Z(now.after)} cy='300' r='9' fill={accent}/><text x={Z(now.after) + (now.after < 0 ? -16 : 16)} y='304' textAnchor={now.after < 0 ? 'end' : 'start'} fontWeight='600' fill={ink}>{signed(now.after)}</text></g>
<text x='24' y='372' fill={ink}>{training ? `Running mean, kept for evaluation mode: ${KEPT.mean.toFixed(1)} → ${now.kept.mean.toFixed(1)}, moved by this batch` : `Running mean, kept from training: ${now.kept.mean.toFixed(1)}. This batch doesn't move it`}</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`The same image: ${signed(dark.after)} beside dark neighbors, ${signed(light.after)} beside bright ones`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!bright} style={btn(!bright)} onClick={() => setBright(false)}>Dark neighbors</button>
<button type='button' aria-pressed={bright} style={{ ...btn(bright), marginRight: 16 }} onClick={() => setBright(true)}>Bright neighbors</button>
<button type='button' aria-pressed={training} style={btn(training)} onClick={() => setTraining(true)}>Training mode</button>
<button type='button' aria-pressed={!training} style={btn(!training)} onClick={() => setTraining(false)}>Evaluation mode</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{training && <span data-claude-text-id='say-train'>These four images set the mean and the standard deviation, so the other three change ours. The batch also pulls the running averages a tenth of the way to its own.</span>}
{!training && <span data-claude-text-id='say-eval'>This is the model as training left it, before any batch here. Its running averages set the mean and the standard deviation, so the other three images don't matter.</span>}
</div>
</div>
</div>;
};
