const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const worth = rank => 1 / Math.log2(rank + 1);
const total = list => list.reduce((a, b) => a + b, 0);
const score = gold => {
if (gold.length === 0) return { recall: null, rr: null, dcg: 0, best: 0, ndcg: null };
const dcg = total(gold.map(worth)), best = total(RANKS.slice(0, gold.length).map(worth));
return { recall: gold.filter(r => r <= 5).length / gold.length, rr: 1 / gold.at(0), dcg, best, ndcg: dcg / best };
};
const two = n => n.toFixed(2);
const short = n => n === 1 ? '1' : two(n);
const sum = (gold, s) => {
const parts = gold.map(r => short(worth(r))), shown = total(parts.map(Number));
const exact = gold.length > 1 && gold.length < 4 && Math.abs(shown - Number(two(s.dcg))) < 0.001;
return exact ? `${parts.join(' + ')} = ${two(s.dcg)}, out of ${two(s.best)} at best` : gold.length === 1 ? `${short(s.dcg)}, out of 1 at best` : `they add up to ${two(s.dcg)}, out of ${two(s.best)} at best`;
};
const story = (gold, s) => gold.length === 0 ? 'none' : s.ndcg > 0.9999 ? (s.recall === 1 ? 'best' : 'full') : s.recall === 1 ? 'mixed' : s.recall === 0 ? 'missed' : 'partly';
export default () => {
const [gold, setGold] = useState([1, 7]);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const s = score(gold), say = story(gold, s), X = r => 24 + (r - 1) * 70 + (r > 5 ? 20 : 0);
const flip = r => setGold(g => g.includes(r) ? g.filter(n => n !== r) : [...g, r].sort((a, b) => a - b));
const is = list => gold.join() === list.join();
const made = gold.filter(r => r <= 5).length;
const bar = (y, v, why) => <g><rect x='150' y={y - 11} width='230' height='14' rx='4' fill={tint}/>{v > 0 && <rect x='150' y={y - 11} width={230 * v} height='14' rx='4' fill={accent}/>}<text x='394' y={y + 1} fontWeight='600' fill={ink}>{v === null ? 'no score' : two(v)}</text><text x='458' y={y + 1} fill={ink}>{why}</text></g>;
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '1px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 14%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 306' role='img' aria-label='One ranked list, three scores: the cut, the first hit, the whole order' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One ranked list, three scores: the cut, the first hit, the whole order</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The first ten of a ranked list. The blue ones are gold: they hold the answer. Mark your own below.</text>
<g data-claude-anchor='cut'><path d='M24 98v-8H366v8' fill='none' stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='cut' x='195' y='82' textAnchor='middle' fontSize='12' fill={ink}>the cut: the prompt gets these five at most</text></g>
<g data-claude-anchor='list'>{RANKS.map(r => { const on = gold.includes(r); return <g key={r} onClick={() => flip(r)} style={{ cursor: 'pointer' }}><rect x={X(r)} y='104' width='62' height='42' rx='8' fill={on ? accent : 'transparent'} fillOpacity={on ? 0.14 : 1} stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text x={X(r) + 31} y='130' textAnchor='middle' fontWeight='600' fill={on ? ink : quiet}>{r}</text><text x={X(r) + 31} y='164' textAnchor='middle' fontSize='12' fontWeight={on ? 600 : 400} fill={on ? ink : quiet}>{short(worth(r))}</text></g>; })}</g>
<text data-claude-text-id='worth' x='24' y='184' fontSize='12' fill={quiet}>what a gold passage adds to the sum behind nDCG, at each rank</text>
<g data-claude-anchor='recall'><text data-claude-text-id='recall' x='24' y='221' fontWeight='600' fill={ink}>Recall@5</text>{bar(220, s.recall, gold.length === 0 ? '' : gold.length === 1 ? (made === 1 ? 'the gold one made the cut' : 'the gold one missed the cut') : `${made} of the ${gold.length} gold ones made the cut`)}</g>
<g data-claude-anchor='rank'><text data-claude-text-id='rr' x='24' y='249' fontWeight='600' fill={ink}>Reciprocal rank</text>{bar(248, s.rr, gold.length === 0 ? '' : `1 / ${gold.at(0)}: the first gold one is at rank ${gold.at(0)}`)}</g>
<g data-claude-anchor='ndcg'><text data-claude-text-id='ndcg' x='24' y='277' fontWeight='600' fill={ink}>nDCG@10</text>{bar(276, s.ndcg, gold.length === 0 ? '' : sum(gold, s))}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{gold.length === 0 ? 'With no gold passage to find, there is no score' : `Recall@5 is ${two(s.recall)}, reciprocal rank ${two(s.rr)}, nDCG@10 ${two(s.ndcg)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 8 }}><span data-claude-text-id='mark' style={{ whiteSpace: 'nowrap', marginRight: 4 }}>Gold at rank</span>{RANKS.map(r => <button key={r} type='button' aria-pressed={gold.includes(r)} style={{ ...btn(gold.includes(r), false), padding: '6px 11px' }} onClick={() => flip(r)}>{r}</button>)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={is([2])} style={btn(is([2]), false)} onClick={() => setGold([2])}>One, at rank 2</button>
<button type='button' aria-pressed={is([1, 7])} style={btn(is([1, 7]), false)} onClick={() => setGold([1, 7])}>Two, at ranks 1 and 7</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{say === 'none' && <span data-claude-text-id='say-none'>A question with no gold passage at all is off-topic, and gets no score. Gold that the search never found would score 0 on all three.</span>}
{say === 'best' && <span data-claude-text-id='say-best'>Every gold passage sits above every other one, and all of them made the cut. No order scores higher.</span>}
{say === 'full' && <span data-claude-text-id='say-full'>The order can't be better, so nDCG is 1. But the cut has only five places, so recall can't reach 1.</span>}
{say === 'mixed' && <span data-claude-text-id='say-mixed'>All the gold made the cut, and recall doesn't ask in what order. nDCG does: a passage that isn't gold sits above one that is.</span>}
{say === 'missed' && <span data-claude-text-id='say-missed'>The prompt gets no gold passage, so recall is 0. The other two still give something for finding one further down.</span>}
{say === 'partly' && <span data-claude-text-id='say-partly'>Gold below the cut never reaches the prompt. Recall counts it as missed, and nDCG gives it only a part of what rank 1 is worth.</span>}
</div>
</div>
</div>;
};
