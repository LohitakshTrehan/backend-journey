const B = [[1, 2, 1, 3, 1, 2], [1, 0, 2, 1, 0, 1], [0, 1, 1, 2, 0, 0]];
const A = [[1, 2, 1, 3, 1, 2, 1, 2], [0, 1, 2, 0, 1, 0, 2, 1], [2, 0, 0, 1, 0, 1, 1, 0]];
const change = rank => B.at(0).map((_, i) => A.at(0).map((_, j) => A.slice(0, rank).reduce((sum, row, k) => sum + B.at(k).at(i) * row.at(j), 0)));
const learned = rank => rank * (B.at(0).length + A.at(0).length);
export default () => {
const [rank, setRank] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const grid = change(rank), GX = 212, GY = 172, CW = 40, CH = 26, ROW = 3;
const cell = (key, x, y, w, h, n, blue) => <g key={key}><rect x={x} y={y} width={w} height={h} fill={blue ? accent : quiet} fillOpacity={blue ? 0.12 : n * 0.035} stroke={blue ? accent : edge} strokeWidth={blue ? 1.5 : 1}/><text x={x + w / 2} y={y + h / 2 + 4.5} textAnchor='middle' fill={ink}>{n}</text></g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '1px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 14%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 398' role='img' aria-label='Two thin matrices change every number, but not freely' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two thin matrices change every number, but not freely</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A toy W, 6 by 8. Blue numbers are learned. The grey grid, B times A, gets added to W: stronger grey, larger number.</text>
<g data-claude-anchor='matrix-a'>{A.slice(0, rank).map((row, k) => row.map((n, j) => cell(`a${k}-${j}`, GX + j * CW, GY - 12 - (rank - k) * CH, CW, CH, n, true)))}<text data-claude-text-id='a' x={GX} y={GY - 21 - rank * CH} fontWeight='600' fill={ink}>A: the rows to mix</text></g>
<g data-claude-anchor='matrix-b'>{B.slice(0, rank).map((col, k) => col.map((n, i) => cell(`b${k}-${i}`, GX - 12 - (rank - k) * 32, GY + i * CH, 32, CH, n, true)))}<text data-claude-text-id='b' x='200' y='346' textAnchor='end' fontWeight='600' fill={ink}>B: how much of each</text></g>
<g data-claude-anchor='change'>{grid.map((row, i) => row.map((n, j) => cell(`c${i}-${j}`, GX + j * CW, GY + i * CH, CW, CH, n, false)))}<rect x={GX} y={GY + ROW * CH} width={8 * CW} height={CH} fill='none' stroke={ink} strokeWidth='2'/><text data-claude-text-id='c' x='372' y='346' textAnchor='middle' fontWeight='600' fill={ink}>the change to W</text></g>
<g data-claude-anchor='one-row'><path d='M534 263H548' stroke={ink} strokeWidth='1.5'/><text data-claude-text-id='this-row' x='554' y='249' fill={ink}>This row is</text>{B.slice(0, rank).map((col, k) => <text key={k} x='554' y={267 + k * 18} fill={ink}>{`${k > 0 ? '+ ' : ''}${col.at(ROW)} × ${rank === 1 ? 'the row of A' : `row ${k + 1} of A`}`}</text>)}</g>
<text data-claude-text-id='real' x='24' y='382' fontSize='12' fill={quiet}>In the lab, at rank 8, A and B hold 64,512 learned numbers, and W has 7,962,624 to change.</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Rank ${rank}: ${learned(rank)} numbers learned, ${grid.flat().filter(n => n > 0).length} changed`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={rank === 1} style={btn(rank === 1)} onClick={() => setRank(1)}>Rank 1</button>
<button type='button' aria-pressed={rank === 2} style={btn(rank === 2)} onClick={() => setRank(2)}>Rank 2</button>
<button type='button' aria-pressed={rank === 3} style={btn(rank === 3)} onClick={() => setRank(3)}>Rank 3</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{rank === 1 && <span data-claude-text-id='say-1'>Every row of the change is A's only row, times the number in B beside it. All 48 numbers move, but in one pattern.</span>}
{rank === 2 && <span data-claude-text-id='say-2'>Now each row mixes two rows of A, in its own amounts, so the rows can differ in shape, not only in size.</span>}
{rank === 3 && <span data-claude-text-id='say-3'>Three rows to mix. On a grid this small, that's almost as many numbers as W has. On the lab's matrix, rank 8 needs fewer than 1 in 100.</span>}
</div>
</div>
</div>;
};
