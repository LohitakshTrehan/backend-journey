const tfScore = (tf, ratio, k1, b) => tf * (k1 + 1) / (tf + k1 * (1 - b + b * ratio));
const adds = (tf, ratio, k1, b) => tfScore(tf, ratio, k1, b) - tfScore(tf - 1, ratio, k1, b);
const three = n => n.toFixed(3);
const worth = (ratio, k1, b) => `1 use ${three(tfScore(1, ratio, k1, b))}, 2 uses ${three(tfScore(2, ratio, k1, b))}, 10 uses ${three(tfScore(10, ratio, k1, b))}`;
export default () => {
const [k, setK] = useState(12);
const [c, setC] = useState(15);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', grid = 'var(--cds-chart-grid)';
const k1 = k / 10, b = c / 20;
const X = n => 56 + n * 27, Y = v => 302 - v * 66;
const gridEnd = v => v > k1 + 1 && Y(k1 + 1) - Y(v) < 20 ? 424 : 596;
const curve = ratio => Array.from({ length: 21 }, (_, n) => `${n === 0 ? 'M' : 'L'}${X(n).toFixed(1)} ${Y(tfScore(n, ratio, k1, b)).toFixed(1)}`).join('');
const uses = Array.from({ length: 20 }, (_, i) => i + 1);
const dots = (ratio, color) => uses.map(n => <circle key={n} cx={X(n)} cy={Y(tfScore(n, ratio, k1, b))} r={n === 1 || n === 2 || n === 10 ? 4.5 : 2} fill={color}/>);
const endA = Y(tfScore(20, 1, k1, b)), endB = Y(tfScore(20, 2, k1, b)), mid = (endA + endB) / 2, half = Math.max(10, (endB - endA) / 2), same = b === 0;
const slider = { display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap' };
return <div>
<svg viewBox='0 0 760 362' role='img' aria-label='The tenth use of a word adds far less than the second' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The tenth use of a word adds far less than the second</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>What a word's uses are worth, in two documents. However many there are, TF stays under the dashed line.</text>
<g data-claude-anchor='axes' fontSize='12'>
<path d={[1, 2, 3].map(v => `M56 ${Y(v)}H${gridEnd(v)}`).join('')} fill='none' stroke={grid}/><path d='M56 84V302H596' fill='none' stroke={edge} strokeWidth='1.25'/>
<text data-claude-text-id='tf' x='46' y='82' textAnchor='end' fontWeight='600' fill={ink}>TF</text><text data-claude-text-id='y3' x='46' y={Y(3) + 4} textAnchor='end' fill={quiet}>3</text><text data-claude-text-id='y2' x='46' y={Y(2) + 4} textAnchor='end' fill={quiet}>2</text><text data-claude-text-id='y1' x='46' y={Y(1) + 4} textAnchor='end' fill={quiet}>1</text><text data-claude-text-id='y0' x='46' y={Y(0) + 4} textAnchor='end' fill={quiet}>0</text>
<text data-claude-text-id='x1' x={X(1)} y='320' textAnchor='middle' fill={quiet}>1</text><text data-claude-text-id='x2' x={X(2)} y='320' textAnchor='middle' fill={quiet}>2</text><text data-claude-text-id='x10' x={X(10)} y='320' textAnchor='middle' fill={quiet}>10</text><text data-claude-text-id='x20' x={X(20)} y='320' textAnchor='middle' fill={quiet}>20</text>
<text data-claude-text-id='uses' x={X(10)} y='340' textAnchor='middle' fill={quiet}>times the document uses the word</text>
</g>
<g data-claude-anchor='just-counting'><path d={`M${X(0)} ${Y(0)}L${X(3.3)} ${Y(3.3)}`} fill='none' stroke={edge} strokeWidth='1.5'/><text data-claude-text-id='counting' x='152' y='82' fontSize='12' fill={quiet}>just counting: every use adds 1</text></g>
<g data-claude-anchor='ceiling'><path d={`M56 ${Y(k1 + 1)}H596`} fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='5 4'/><text x='596' y={Y(k1 + 1) - 7} textAnchor='end' fill={ink}>{`the ceiling, k1 + 1 = ${(k1 + 1).toFixed(1)}`}</text></g>
{!same && <g data-claude-anchor='long-document'><path d={curve(2)} fill='none' stroke={line} strokeWidth='1.5'/>{dots(2, line)}<path d={`M606 ${mid + half}h14`} fill='none' stroke={line} strokeWidth='1.5'/><text data-claude-text-id='long' x='626' y={mid + half + 4} fill={ink}>twice as long</text></g>}
<g data-claude-anchor='average-document'><path d={curve(1)} fill='none' stroke={accent} strokeWidth='2'/>{dots(1, accent)}<path d={`M606 ${same ? mid : mid - half}h14`} fill='none' stroke={accent} strokeWidth='2'/>{!same && <text data-claude-text-id='average' x='626' y={mid - half + 4} fill={ink}>average length</text>}{same && <text data-claude-text-id='both' x='626' y={mid + 4} fill={ink}>both lengths</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{`Average length: ${worth(1, k1, b)}`}</div>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Twice as long: ${worth(2, k1, b)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 28px', fontSize: 13 }}>
<label style={slider}>{`k1: ${k1.toFixed(1)}`}<input type='range' min='2' max='20' step='1' value={k} onChange={e => setK(Number(e.target.value))} style={{ width: 200 }}/></label>
<label style={slider}>{`b: ${b.toFixed(2)}`}<input type='range' min='0' max='20' step='1' value={c} onChange={e => setC(Number(e.target.value))} style={{ width: 200 }}/></label>
</div>
<div style={{ minHeight: 42, marginTop: 12 }}>
<span>{`In the document of average length, the second use adds ${three(adds(2, 1, k1, b))} and the tenth ${three(adds(10, 1, k1, b))}. `}</span>
{!same && <span data-claude-text-id='say-first'>Its first use is worth 1, wherever the sliders are.</span>}
{same && <span data-claude-text-id='say-same'>With b at 0, length doesn't count, and the two curves are one.</span>}
</div>
</div>
</div>;
};
