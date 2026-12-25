const NAMES = ['A', 'B', 'C'];
const START = [1, 2, 3];
const softmax = z => { const m = Math.max(...z), e = z.map(v => Math.exp(v - m)), all = e.reduce((a, b) => a + b, 0); return e.map(v => v / all); };
const lossOf = (z, label) => -Math.log(softmax(z).at(label));
const pushes = (z, label) => softmax(z).map((p, i) => (i === label ? 1 : 0) - p);
const stepOn = (z, label) => { const d = pushes(z, label); return z.map((v, i) => v + d.at(i)); };
const risen = (scores, label) => { if (scores.length < 2) return -1; const was = softmax(scores.at(-2)), now = softmax(scores.at(-1)); return now.findIndex((v, i) => i !== label && v > was.at(i)); };
const signed = v => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(3)}`;
const plain = v => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
export default () => {
const [label, setLabel] = useState(0);
const [scores, setScores] = useState([START]);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const z = scores.at(-1), p = softmax(z), push = pushes(z, label), loss = lossOf(z, label), taken = scores.length - 1, done = taken >= 10;
const odd = risen(scores, label), was = softmax(scores.at(Math.max(taken - 1, 0))), further = NAMES.find((n, i) => i !== label && i !== odd);
const uneven = Math.round(push.reduce((a, v) => a + Number(v.toFixed(3)), 0) * 1000) !== 0;
const Y = v => 276 - v * 160;
const choose = i => { setLabel(i); setScores([START]); };
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='The true class is pushed up by as much as the others are pushed down' fontSize='13'>
<defs><marker id='push-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The true class is pushed up by as much as the others are pushed down</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Bars are probabilities. An arrow is the push on a score, as long as the gap from the bar to its goal.</text>
<path d={`M24 ${Y(0)}H736`} stroke={edge} strokeWidth='1.25'/>
{NAMES.map((n, i) => { const x = 60 + i * 240, yes = i === label, y = Y(p.at(i)), goal = Y(yes ? 1 : 0), far = Math.abs(goal - y); return <g key={n} data-claude-anchor={`class-${n}`}>
<text x={x} y='88' fontWeight='600' fill={ink}>{yes ? `${n}, the true class` : n}</text>
<path d={`M${x - 10} ${goal}H${x + 96}`} stroke={ink} strokeWidth='1.5' strokeDasharray='4 3'/><text x={x + 102} y={goal + (yes ? 4 : -6)} fontSize='12' fill={quiet}>{yes ? 'goal 1' : 'goal 0'}</text>
<rect x={x} y={y} width='56' height={Y(0) - y} fill={yes ? accent : tint} fillOpacity={yes ? 0.16 : 1} stroke={yes ? accent : edge} strokeWidth={yes ? 2 : 1.25}/>
{far > 10 && <path d={`M${x + 74} ${y}V${goal + (yes ? 2 : -2)}`} stroke={quiet} strokeWidth='1.5' markerEnd='url(#push-arrow)'/>}
<text x={x + 84} y={far > (yes ? 30 : 44) ? (y + goal) / 2 + 4 : yes ? y + 24 : Math.min(y - 10, Y(0) - 24)} fontWeight='600' fill={ink}>{signed(push.at(i))}</text>
<text x={x} y='296' fill={ink}>{`probability ${p.at(i).toFixed(3)}`}</text><text x={x} y='316' fill={quiet}>{`score ${plain(z.at(i))}`}</text></g>; })}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${taken === 0 ? 'At the start' : taken === 1 ? 'After 1 step' : `After ${taken} steps`}: loss ${loss.toFixed(2)}. The three pushes add up to 0${uneven ? ', before rounding' : ''}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<span data-claude-text-id='true-class'>True class:</span>
{NAMES.map((n, i) => <button key={n} type='button' aria-pressed={i === label} style={btn(i === label, false)} onClick={() => choose(i)}>{n}</button>)}
<button type='button' disabled={done} style={{ ...btn(false, done), marginLeft: 16 }} onClick={() => setScores([...scores, stepOn(z, label)])}>Take a step</button>
<button type='button' disabled={taken === 0} style={btn(false, taken === 0)} onClick={() => setScores([START])}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>{`${NAMES.at(label)} holds ${p.at(label).toFixed(3)} of the probability, so its score is pushed up by the ${(1 - p.at(label)).toFixed(3)} it's missing. The other two are pushed down by exactly what they hold. ${odd >= 0 ? `${NAMES.at(odd)}'s score fell, yet its bar grew, from ${was.at(odd).toFixed(3)} to ${p.at(odd).toFixed(3)}: ${further}'s score fell much further, so ${NAMES.at(odd)}'s share of the total rose.` : 'A step adds each push to its score. Then the bars share out 1 again, so a bar can grow while its score falls.'}`}</div>
</div>
</div>;
};
