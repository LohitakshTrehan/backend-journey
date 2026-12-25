const END = 5;
const net = n => { const at = i => i * END / n, slope = i => (Math.sin(at(i + 1)) - Math.sin(at(i))) / (END / n); return Array.from({ length: n }, (_, i) => ({ t: at(i), w: i === 0 ? slope(0) : slope(i) - slope(i - 1) })); };
const one = (q, x, relu) => q.w * (relu ? Math.max(0, x - q.t) : x - q.t);
const total = (cells, x, relu) => cells.reduce((s, q) => s + one(q, x, relu), 0);
const gap = (cells, relu) => Math.max(...Array.from({ length: 1001 }, (_, i) => Math.abs(total(cells, i * END / 1000, relu) - Math.sin(i * END / 1000))));
export default () => {
const [n, setN] = useState(4), [relu, setRelu] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const cells = net(n), X = x => 64 + (x + 0.5) * 122, Y = v => 220 - v * 48, Z = v => 374 - v * 10;
const line = (f, place) => { const xs = [-0.5, ...cells.map(q => q.t), END]; return xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${X(x).toFixed(1)} ${place(f(x)).toFixed(1)}`).join(''); };
const curve = Array.from({ length: 101 }, (_, i) => `${i === 0 ? 'M' : 'L'}${X(i * END / 100).toFixed(1)} ${Y(Math.sin(i * END / 100)).toFixed(1)}`).join('');
const btn = on => ({ font: 'inherit', fontSize: 13, padding: on ? '5px 11px' : '6px 12px', borderRadius: 8, border: `${on ? 2 : 1}px solid ${on ? accent : edge}`, background: 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 440' role='img' aria-label='Each ReLU adds one bend; without them, any number of neurons draws a straight line' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each ReLU adds one bend; without them, any number of neurons draws a straight line</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One input, x, and one hidden layer. The weights are worked out by hand, not trained.</text>
<g data-claude-anchor='key'><path d='M24 76H46' stroke={edge} strokeWidth='5'/><text data-claude-text-id='key-curve' x='54' y='80' fill={ink}>the curve to copy, sin(x)</text><path d='M236 76H258' stroke={accent} strokeWidth='2.5'/><text data-claude-text-id='key-net' x='266' y='80' fill={ink}>the network's output</text>{relu && <g><circle cx='424' cy='76' r='4.5' fill={accent}/><text data-claude-text-id='key-bend' x='436' y='80' fill={ink}>a bend, one for each neuron</text></g>}</g>
<g data-claude-anchor='output'>{[1, 0, -1].map(v => <g key={v}><path d={v === 0 ? `M58 ${Y(0)}H735` : `M58 ${Y(v)}h6`} stroke={edge} strokeWidth='1.25'/><text x='52' y={Y(v) + 4} textAnchor='end' fontSize='12' fill={quiet}>{v}</text></g>)}<path d='M64 96V276' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='from' x='125' y='288' textAnchor='middle' fontSize='12' fill={quiet}>x = 0</text><text data-claude-text-id='to' x='735' y='288' textAnchor='end' fontSize='12' fill={quiet}>x = 5</text>
<path d={curve} fill='none' stroke={edge} strokeWidth='5' strokeLinecap='round'/>
<path d={line(x => total(cells, x, relu), Y)} fill='none' stroke={accent} strokeWidth='2.5'/>
{relu && cells.map(q => <circle key={q.t} cx={X(q.t)} cy={Y(total(cells, q.t, true))} r='4.5' fill={accent}/>)}</g>
<g data-claude-anchor='neurons'><text data-claude-text-id='neurons' x='24' y='312' fontWeight='600' fill={ink}>Each neuron times its output weight, on a smaller scale: the blue line is their sum</text>
<path d={`M58 ${Z(0)}H735`} stroke={edge} strokeWidth='1.25'/><path d='M64 324V424' stroke={edge} strokeWidth='1.25'/>{[4, -4].map(v => <g key={v}><path d={`M58 ${Z(v)}h6`} stroke={edge} strokeWidth='1.25'/><text x='52' y={Z(v) + 4} textAnchor='end' fontSize='12' fill={quiet}>{v}</text></g>)}<text data-claude-text-id='zero' x='52' y='378' textAnchor='end' fontSize='12' fill={quiet}>0</text>
{cells.map(q => <path key={q.t} d={line(x => one(q, x, relu), Z)} fill='none' stroke={quiet} strokeWidth='1.5'/>)}
{relu && cells.map(q => <circle key={q.t} cx={X(q.t)} cy={Z(0)} r='3.5' fill={accent}/>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{relu ? `${n} neurons, ${n} bends: at most ${gap(cells, true).toFixed(2)} from the curve` : `${n} neurons, one straight line: up to ${gap(cells, false).toFixed(2)} from the curve`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={relu} style={btn(relu)} onClick={() => setRelu(true)}>ReLU on</button>
<button type='button' aria-pressed={!relu} style={{ ...btn(!relu), marginRight: 16 }} onClick={() => setRelu(false)}>ReLU off</button>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}>{`Neurons: ${n}`}<input type='range' min='2' max='8' step='1' value={n} onChange={e => setN(Number(e.target.value))} style={{ width: 220 }}/></label>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{relu && <span data-claude-text-id='say-on'>Each neuron stays at 0 until its bend, then climbs or falls in a straight line. Where one starts, the sum turns.</span>}
{!relu && <span data-claude-text-id='say-off'>Without ReLU no neuron bends, and a sum of straight lines is a straight line. More neurons move it, but never bend it.</span>}
</div>
</div>
</div>;
};
