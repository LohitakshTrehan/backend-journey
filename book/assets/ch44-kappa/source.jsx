const CASES = { worked: [20, 5, 10, 15], always: [30, 0, 10, 0], same: [40, 0, 0, 0] };
const agree = ([yy, yn, ny, nn]) => {
const n = yy + yn + ny + nn, you = yy + yn, judge = yy + ny, po = (yy + nn) / n;
const pe = (you / n) * (judge / n) + ((n - you) / n) * ((n - judge) / n);
return { n, you, judge, po, pe, kappa: pe === 1 ? null : (po - pe) / (1 - pe) };
};
const pct = x => `${Math.round(x * 100)}%`;
export default () => {
const [pick, setPick] = useState('worked');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const counts = Object.entries(CASES).find(([k]) => k === pick).at(1), a = agree(counts), X = v => 392 + v * 344;
const cell = (x, y, n, same) => <g><rect x={x} y={y} width='84' height='52' rx='8' fill='none' stroke={same ? quiet : edge} strokeWidth={same ? 1.5 : 1.25}/><text x={x + 42} y={y + (same ? 25 : 31)} textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>{n}</text>{same && <text x={x + 42} y={y + 42} textAnchor='middle' fontSize='12' fill={quiet}>agree</text>}</g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '1px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 14%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='Kappa counts only the agreement chance does not explain' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Kappa counts only the agreement chance doesn't explain</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Grey: what chance would give, from how often each of you says yes. Blue: agreement beyond that.</text>
<g data-claude-anchor='matrix'><text data-claude-text-id='judge-says' x='190' y='90' textAnchor='middle' fill={ink}>The judge says</text><text data-claude-text-id='j-yes' x='144' y='112' textAnchor='middle' fontWeight='600' fill={ink}>yes</text><text data-claude-text-id='j-no' x='236' y='112' textAnchor='middle' fontWeight='600' fill={ink}>no</text>
<text data-claude-text-id='you-yes' x='24' y='152' fontWeight='600' fill={ink}>You say yes</text><text data-claude-text-id='you-no' x='24' y='212' fontWeight='600' fill={ink}>You say no</text>
{cell(102, 122, counts.at(0), true)}{cell(194, 122, counts.at(1), false)}{cell(102, 182, counts.at(2), false)}{cell(194, 182, counts.at(3), true)}
<text x='290' y='152' fontSize='12' fill={quiet}>{a.you}</text><text x='290' y='212' fontSize='12' fill={quiet}>{a.n - a.you}</text><text x='144' y='253' textAnchor='middle' fontSize='12' fill={quiet}>{a.judge}</text><text x='236' y='253' textAnchor='middle' fontSize='12' fill={quiet}>{a.n - a.judge}</text><text x='290' y='253' fontSize='12' fill={quiet}>{`of ${a.n}`}</text></g>
<g data-claude-anchor='line'><text data-claude-text-id='all' x='392' y='90' fill={ink}>All the answers you both graded</text>
<rect x='392' y='146' width='344' height='34' rx='4' fill='none' stroke={edge} strokeWidth='1.25'/><rect x='392' y='146' width={344 * a.pe} height='34' rx='4' fill={tint}/>{a.po > a.pe && <rect x={X(a.pe)} y='146' width={344 * (a.po - a.pe)} height='34' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>}
<path d={`M${X(a.po)} 140V${186}`} stroke={ink} strokeWidth='1.5'/><text x={X(a.po)} y='132' textAnchor={a.po > 0.9 ? 'end' : 'middle'} fill={ink}>{`you agree on ${pct(a.po)}`}</text>
<path d={`M392 192v6H${X(a.pe)}v-6`} fill='none' stroke={quiet} strokeWidth='1.5'/><text x={(392 + X(a.pe)) / 2} y='216' textAnchor='middle' fill={ink}>{`chance: ${pct(a.pe)}`}</text>
{a.pe < 1 && <path d={`M${X(a.pe) + 4} 192v6H736v-6`} fill='none' stroke={quiet} strokeWidth='1.5'/>}{a.pe < 1 && <text x={(X(a.pe) + 740) / 2} y='216' textAnchor='middle' fill={ink}>{`left: ${pct(1 - a.pe)}`}</text>}</g>
<g data-claude-anchor='kappa'><text data-claude-text-id='kappa' x='392' y='253' fontWeight='600' fill={ink}>Kappa</text><text x='438' y='253' fill={ink}>{a.kappa === null ? '= 0% of the 0% left, which is no number' : `= ${pct(a.po - a.pe)} of the ${pct(1 - a.pe)} left = ${Number(a.kappa.toFixed(2))}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`You agree on ${pct(a.po)}, and chance alone gives ${pct(a.pe)}: kappa ${a.kappa === null ? 'can\'t be computed' : `is ${Number(a.kappa.toFixed(2))}`}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={pick === 'worked'} style={btn(pick === 'worked')} onClick={() => setPick('worked')}>The worked example</button>
<button type='button' aria-pressed={pick === 'always'} style={btn(pick === 'always')} onClick={() => setPick('always')}>A judge that always says yes</button>
<button type='button' aria-pressed={pick === 'same'} style={btn(pick === 'same')} onClick={() => setPick('same')}>Every grade the same</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{pick === 'worked' && <span data-claude-text-id='say-worked'>You say yes to half the answers, the judge to 60% of them. By chance you'd both say yes to 0.5 × 0.6 = 30%, and both no to 0.5 × 0.4 = 20%. That's the 50%.</span>}
{pick === 'always' && <span data-claude-text-id='say-always'>It agrees more often than the judge in the worked example, without reading a word. By chance you'd both say yes to 0.75 × 1 = 75%, and both no to 0.25 × 0 = 0%.</span>}
{pick === 'same' && <span data-claude-text-id='say-same'>You both said yes every time. Two raters with only one grade between them can't disagree, so agreeing says nothing about the judge.</span>}
</div>
</div>
</div>;
};
