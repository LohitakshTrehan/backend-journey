const NAMES = ['A', 'B', 'C', 'D'];
const DOTS = [0.6, 0.1, 0, 0.5];
const OWN = 3, REST = 0.0001;
const shares = times => NAMES.map((_, i) => i === 0 ? REST * times : REST);
const softmax = z => { const m = Math.max(...z), e = z.map(v => Math.exp(v - m)), all = e.reduce((a, b) => a + b, 0); return e.map(v => v / all); };
const cooled = () => DOTS.map(d => d / 0.1);
const corrected = times => cooled().map((z, i) => z - Math.log(shares(times).at(i)));
const pct = v => `${(v * 100).toFixed(1)}%`;
const share = q => `${Number((q * 100).toFixed(2))}%`;
export default () => {
const [times, setTimes] = useState(100);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const q = shares(times), before = softmax(cooled()), after = softmax(corrected(times));
const X = i => 176 + i * 140;
const cell = (row, i, y, h) => { const own = row === i; return <rect key={i} x={X(i)} y={y} width='132' height={h} rx='6' fill={own ? accent : tint} fillOpacity={own ? 0.14 : 1} stroke={own ? accent : 'none'} strokeWidth={own ? 2 : 0}/>; };
const bars = (p, sums, base) => <g><path d={`M176 ${base}H728`} stroke={edge} strokeWidth='1.25'/>{p.map((v, i) => { const h = Math.max(1.5, v * 60); return <g key={i}><rect x={X(i) + 42} y={base - h} width='48' height={h} fill={i === OWN ? accent : tint} fillOpacity={i === OWN ? 0.16 : 1} stroke={i === OWN ? accent : edge} strokeWidth={i === OWN ? 2 : 1.25}/><text x={X(i) + 66} y={base - h - 7} textAnchor='middle' fontWeight='600' fill={ink}>{pct(v)}</text><text x={X(i) + 66} y={base + 18} textAnchor='middle' fontSize='12' fill={quiet}>{sums.at(i)}</text></g>; })}</g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const tidy = v => Number(v.toFixed(1)).toString();
return <div>
<svg viewBox='0 0 760 440' role='img' aria-label='A popular movie is a wrong answer more often, so each time it counts less' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A popular movie is a wrong answer more often, so each time it counts less</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A batch of four, numbers made up. Blue is the movie the user rated: the right answer in that row.</text>
<g data-claude-anchor='movies'><text data-claude-text-id='movies' x='24' y='84' fill={ink}>Movie, and its Q</text>{NAMES.map((n, i) => <text key={n} x={X(i) + 66} y='84' textAnchor='middle' fontWeight='600' fill={ink}>{`${n}: ${share(q.at(i))}`}</text>)}</g>
<g data-claude-anchor='batch'><text data-claude-text-id='user-1' x='24' y='110' fill={quiet}>User 1</text><text data-claude-text-id='user-2' x='24' y='134' fill={quiet}>User 2</text><text data-claude-text-id='user-3' x='24' y='158' fill={quiet}>User 3</text><text data-claude-text-id='user-4' x='24' y='190' fontWeight='600' fill={ink}>User 4: dot products</text>{NAMES.map((_, i) => cell(0, i, 96, 20))}{NAMES.map((_, i) => cell(1, i, 120, 20))}{NAMES.map((_, i) => cell(2, i, 144, 20))}{NAMES.map((_, i) => cell(3, i, 170, 30))}{DOTS.map((d, i) => <text key={i} x={X(i) + 66} y='190' textAnchor='middle' fontWeight='600' fill={ink}>{d}</text>)}</g>
<g data-claude-anchor='without'><text data-claude-text-id='without' x='24' y='262' fontWeight='600' fill={ink}>Divided by 0.1,</text><text data-claude-text-id='without-2' x='24' y='280' fill={ink}>then softmax</text>{bars(before, DOTS.map(d => `${d} ÷ 0.1 = ${tidy(d / 0.1)}`), 288)}</g>
<g data-claude-anchor='with'><text data-claude-text-id='with' x='24' y='374' fontWeight='600' fill={ink}>Minus log Q too,</text><text data-claude-text-id='with-2' x='24' y='392' fill={ink}>then softmax</text>{bars(after, corrected(times).map((z, i) => `${tidy(DOTS.at(i) / 0.1)} + ${(-Math.log(q.at(i))).toFixed(1)} = ${z.toFixed(1)}`), 400)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{times === 1 ? `User 4\'s push down on A\'s score is ${before.at(0).toFixed(2)}, with or without the correction` : `User 4\'s push down on A\'s score is ${before.at(0).toFixed(2)} without the correction and ${after.at(0).toFixed(2)} with it`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<span data-claude-text-id='rated'>A is rated:</span>
{[1, 10, 100].map(n => <button key={n} type='button' aria-pressed={times === n} style={btn(times === n)} onClick={() => setTimes(n)}>{n === 1 ? 'As often as the others' : `${n} times as often`}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 82, marginTop: 12 }}>
{times === 1 && <span data-claude-text-id='say-1'>With equal shares, subtracting log Q adds the same 9.2 to every score. Softmax only sees the differences between scores, so nothing changes.</span>}
{times === 10 && <span data-claude-text-id='say-10'>A turns up as a wrong answer 10 times as often as B or C, so beside theirs its weight, e to the score, is cut to a tenth. Its push falls by less, because softmax rescales the four to add up to 100%. This is for training only: at serving time the plain dot products are compared, and A's 0.6 is still above D's 0.5.</span>}
{times === 100 && <span data-claude-text-id='say-100'>A turns up as a wrong answer 100 times as often as B or C, so beside theirs its weight, e to the score, is cut to a hundredth. Its push falls by less, because softmax rescales the four to add up to 100%. This is for training only: at serving time the plain dot products are compared, and A's 0.6 is still above D's 0.5.</span>}
</div>
</div>
</div>;
};
