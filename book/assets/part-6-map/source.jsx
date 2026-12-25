const FIRST = 49, LAST = 55;
export default () => {
const [ch, setCh] = useState(LAST);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const badge = (x, y, n) => <g key={n}><circle cx={x} cy={y} r='11' fill={n === ch ? accent : page} stroke={n === ch ? accent : edge} strokeWidth='1.25'/><text x={x} y={y + 4} textAnchor='middle' fontSize='12' fontWeight='600' fill={n === ch ? page : ink}>{n}</text></g>;
const box = (x, y, w, h, on) => <g><rect x={x} y={y} width={w} height={h} rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{on && <rect x={x} y={y} width={w} height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>}</g>;
const lesson = (x, n) => <g>{box(x, 68, 112, 48, n === ch)}{badge(x + 19, 92, n)}</g>;
const part = (x, y, from) => <g>{box(x, y, 140, 84, from.includes(ch))}{from.map((n, i) => badge(x + 23 + i * 27, y + 63, n))}</g>;
const go = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#p6-arrow)'/>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 436' role='img' aria-label='Chapter 55&apos;s recommender is built from the chapters before it' fontSize='13'>
<defs><marker id='p6-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Chapter 55's recommender is built from the chapters before it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>On top, what each chapter teaches. In the grey frame, where it comes back.</text>
<g data-claude-anchor='chapters' fontSize='12'>{lesson(24, 49)}{lesson(144, 50)}{lesson(264, 51)}{lesson(384, 52)}{lesson(504, 53)}{lesson(624, 54)}
<text data-claude-text-id='c48' x='61' y='88' fill={ink}>gradients,</text><text data-claude-text-id='c48-2' x='61' y='104' fill={ink}>softmax</text><text data-claude-text-id='c49' x='181' y='88' fill={ink}>splits and</text><text data-claude-text-id='c49-2' x='181' y='104' fill={ink}>measures</text><text data-claude-text-id='c50' x='301' y='88' fill={ink}>boosted</text><text data-claude-text-id='c50-2' x='301' y='104' fill={ink}>trees</text><text data-claude-text-id='c51' x='421' y='88' fill={ink}>layers that</text><text data-claude-text-id='c51-2' x='421' y='104' fill={ink}>learn</text><text data-claude-text-id='c52' x='541' y='88' fill={ink}>PyTorch,</text><text data-claude-text-id='c52-2' x='541' y='104' fill={ink}>safe saves</text><text data-claude-text-id='c53' x='661' y='88' fill={ink}>attention,</text><text data-claude-text-id='c53-2' x='661' y='104' fill={ink}>embeddings</text></g>
<g data-claude-anchor='recommender'><rect x='24' y='136' width='712' height='284' rx='10' fill={tint} stroke={ch === 55 ? accent : 'none'} strokeWidth='2'/>{badge(51, 160, 55)}<text data-claude-text-id='recommender' x='71' y='164' fontWeight='600' fill={ink}>The recommender</text></g>
<g data-claude-anchor='flow'>{go('M180 282L218 248')}{go('M180 306L218 340')}{go('M360 248L398 282')}{go('M360 340L398 306')}{go('M540 282L578 248')}{go('M650 272V314')}{go('M180 294H398')}</g>
<g data-claude-anchor='split'>{part(40, 252, [50])}<text data-claude-text-id='split' x='54' y='275' fontWeight='600' fill={ink}>Split by time</text><text data-claude-text-id='split-2' x='54' y='293' fontSize='12' fill={quiet}>judged on the future</text></g>
<g data-claude-anchor='factorization'>{part(220, 188, [49, 50, 54])}<text data-claude-text-id='mf' x='234' y='211' fontWeight='600' fill={ink}>Factorization</text><text data-claude-text-id='mf-2' x='234' y='229' fontSize='12' fill={quiet}>proposes movies</text></g>
<g data-claude-anchor='towers'>{part(220, 316, [49, 52, 53, 54])}<text data-claude-text-id='towers' x='234' y='339' fontWeight='600' fill={ink}>Two towers</text><text data-claude-text-id='towers-2' x='234' y='357' fontSize='12' fill={quiet}>propose movies too</text></g>
<g data-claude-anchor='ranker'>{part(400, 252, [50, 51])}<text data-claude-text-id='ranker' x='414' y='275' fontWeight='600' fill={ink}>The ranker</text><text data-claude-text-id='ranker-2' x='414' y='293' fontSize='12' fill={quiet}>puts them in order</text></g>
<g data-claude-anchor='service'>{part(580, 188, [53])}<text data-claude-text-id='service' x='594' y='211' fontWeight='600' fill={ink}>The service</text><text data-claude-text-id='service-2' x='594' y='229' fontSize='12' fill={quiet}>answers with ten</text></g>
<g data-claude-anchor='drift'>{part(580, 316, [49, 50, 51, 53])}<text data-claude-text-id='drift' x='594' y='339' fontWeight='600' fill={ink}>Drift checks</text><text data-claude-text-id='drift-2' x='594' y='357' fontSize='12' fill={quiet}>watch its inputs</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{ch === 49 && <span data-claude-text-id='is-49'>49. Both models that propose movies learn by its gradient steps</span>}{ch === 50 && <span data-claude-text-id='is-50'>50. Its honest split comes back, by date instead of by text</span>}{ch === 51 && <span data-claude-text-id='is-51'>51. The ranker is its gradient boosting</span>}{ch === 52 && <span data-claude-text-id='is-52'>52. Each tower is a small network like the one you build there</span>}{ch === 53 && <span data-claude-text-id='is-53'>53. The towers train in PyTorch, as the image network does there</span>}{ch === 54 && <span data-claude-text-id='is-54'>54. Every user and movie gets a list of numbers, as each token does there</span>}{ch === 55 && <span data-claude-text-id='is-55'>55. The parts, joined: propose, rank, answer, and watch</span>}</div>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={btn(ch === FIRST)} disabled={ch === FIRST} onClick={() => setCh(n => Math.max(FIRST, n - 1))}>Back</button>
<button type='button' style={btn(ch === LAST)} disabled={ch === LAST} onClick={() => setCh(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{ch === 49 && <span data-claude-text-id='say-49'>The towers also use its softmax, which turns scores into probabilities. And it warns about features computed one way in training and another in service: Chapter 55 computes them with one function, and its drift checks can show what still differs.</span>}
{ch === 50 && <span data-claude-text-id='say-50'>Factorization borrows its sigmoid, which turns a score into a probability. One of its measures, AUC, grades the order the ranker puts movies in. And it asks you to keep watching a live model: here, the drift checks watch its inputs.</span>}
{ch === 51 && <span data-claude-text-id='say-51'>You write boosting from scratch there, and use scikit-learn's version here. Its way of finding which features matter comes back too. And it asks you to watch each input against its training values: the drift checks do.</span>}
{ch === 52 && <span data-claude-text-id='say-52'>It has two layers with a bend between them. You write the backward walk that trains such a network yourself in Chapter 52; here PyTorch does it.</span>}
{ch === 53 && <span data-claude-text-id='say-53'>Its habit of saving a model comes along too: write a new file whole, then move it into place, so the service never loads half a model. And the drift checks watch the inputs, as it asks.</span>}
{ch === 54 && <span data-claude-text-id='say-54'>That list is an embedding, learned in training. A user's list and a movie's list together make the movie's score. Chapter 54's attention isn't used here.</span>}
{ch === 55 && <span data-claude-text-id='say-55'>New in Chapter 55: the two models that propose movies, three windows of time, features that stay fresh as ratings arrive, and an alarm for when the users stop looking like the ones the models trained on.</span>}
</div>
</div>
</div>;
};
