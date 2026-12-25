const DAY = [
{ what: 'Alice\'s $20 top-up succeeds', posts: [['provider:fake', 2000], ['wallet:alice', -2000]] },
{ what: 'Bob\'s $5 top-up succeeds', posts: [['provider:fake', 500], ['wallet:bob', -500]] },
{ what: 'Alice pays Bob $5', posts: [['wallet:alice', 500], ['wallet:bob', -500]] },
{ what: 'Bob\'s $5 top-up is refunded to his card', posts: [['wallet:bob', 500], ['provider:fake', -500]] },
{ what: 'The provider pays out, less its fees', posts: [['bank:operating', 1867], ['fees:provider', 133], ['provider:fake', -2000]] }];
const HAVE = ['provider:fake', 'bank:operating', 'fees:provider'], OWE = ['wallet:alice', 'wallet:bob'];
const sum = xs => xs.reduce((a, b) => a + b, 0);
const balance = (name, step) => sum(DAY.slice(0, step).flatMap(t => t.posts).filter(p => p.at(0) === name).map(p => p.at(1)));
const bar = (names, step) => { let x = 0; return names.map(name => { const cents = balance(name, step), from = x; x += Math.abs(cents); return { name, cents, from, to: x }; }).filter(s => s.cents !== 0); };
const size = (names, step) => sum(bar(names, step).map(s => s.to - s.from));
const fresh = (names, step) => step === 0 ? [] : bar(names, step).flatMap(s => { const old = bar(names, step - 1).find(o => o.name === s.name); if (!old) return [{ from: s.from, to: s.to }]; return [{ from: s.from, to: Math.min(old.from, s.to) }, { from: Math.max(old.to, s.from), to: s.to }].filter(p => p.to > p.from); });
const kept = (names, step) => step === 0 ? [] : bar(names, step).flatMap(s => { const old = bar(names, step - 1).find(o => o.name === s.name); return old && s.to - s.from > old.to - old.from ? [{ name: s.name, from: Math.max(s.from, old.from), to: Math.min(s.to, old.to) }] : []; });
const signed = n => `${n > 0 ? '+' : ''}${n}`;
const result = step => step === 0 ? 'The day starts with every account at 0' : `Alice sees $${(Math.abs(balance('wallet:alice', step)) / 100).toFixed(2)}, stored as ${balance('wallet:alice', step)}. All five accounts sum to ${sum([...HAVE, ...OWE].map(n => balance(n, step)))}`;
export default () => {
const [step, setStep] = useState(3);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const K = 712 / 2500, X = c => 24 + c * K, last = DAY.length, day = step > 0 ? DAY.at(step - 1) : null, H = 42;
const draw = (names, y, label) => { const now = size(names, step), was = step > 0 ? size(names, step - 1) : 0; return <g>{was > now && <g><rect x={X(now)} y={y} width={(was - now) * K} height={H} fill='none' stroke={quiet} strokeWidth='1.25' strokeDasharray='4 4'/><text x={X((now + was) / 2)} y={y + 26} textAnchor='middle' fill={quiet}>{`${was - now} gone`}</text></g>}{bar(names, step).map(s => <rect key={s.name} x={X(s.from)} y={y} width={(s.to - s.from) * K} height={H} fill={tint} stroke={edge} strokeWidth='1.25'/>)}{fresh(names, step).map(p => <g key={p.from}><rect x={X(p.from)} y={y} width={(p.to - p.from) * K} height={H} fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/><text x={X((p.from + p.to) / 2)} y={y + 26} textAnchor='middle' fontWeight='600' fill={ink}>{`${p.to - p.from}${step === 3 ? ' from Alice' : ''}`}</text></g>)}{kept(names, step).map(p => <text key={`kept-${p.name}`} x={X((p.from + p.to) / 2)} y={y + 26} textAnchor='middle' fill={quiet}>{`${p.name === 'wallet:bob' ? 'Bob\'s ' : ''}${p.to - p.from} before`}</text>)}{bar(names, step).map(s => <text key={s.name} x={X((s.from + s.to) / 2)} y={label} textAnchor='middle' fill={ink}>{`${s.name} ${s.cents}`}</text>)}</g>; };
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='After every transfer, the two bars are equally long' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>After every transfer, the two bars are equally long</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>In cents. Blue is what the last transfer added or moved, and a dashed box is what it took away.</text>
<text data-claude-text-id='have' x='24' y='86' fontWeight='600' fill={ink}>What we own, are owed or have spent (+)</text>
<text data-claude-text-id='owe' x='24' y='249' fontWeight='600' fill={ink}>What we owe (-)</text>
<g data-claude-anchor='have-bar'>{draw(HAVE, 116, 107)}</g>
<g data-claude-anchor='owe-bar'>{draw(OWE, 168, 227)}</g>
<path d='M24 268H736' stroke={edge} strokeWidth='1.25'/>
<g data-claude-anchor='transfer'><text x='24' y='294' fontWeight='600' fill={ink}>{day ? `${step}. ${day.what}` : 'No transfer yet'}</text><text x='24' y='316' fill={ink}>{day ? `${day.posts.map(p => `${p.at(0)} ${signed(p.at(1))}`).join('  ·  ')}  ·  sum ${sum(day.posts.map(p => p.at(1)))}` : 'Press Next for the first one'}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(step)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(step === 0)} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={btn(step === last)} disabled={step === last} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>We have nothing, and we owe nothing.</span>}
{step === 1 && <span data-claude-text-id='say-1'>Both bars grow. The provider owes us $20 more, and we owe Alice $20 more.</span>}
{step === 2 && <span data-claude-text-id='say-2'>Both bars grow again, by Bob's $5.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Only the lower bar changes. Adding 500 to Alice's -2000 makes it -1500: we owe her less, and we owe Bob that much more.</span>}
{step === 4 && <span data-claude-text-id='say-4'>Both bars shrink. We owe Bob $5 less, and the provider owes us $5 less.</span>}
{step === 5 && <span data-claude-text-id='say-5'>Only the upper bar changes. The $20 the provider owed us becomes money in our bank, and fees we have spent. We still owe Alice and Bob.</span>}
</div>
</div>
</div>;
};
