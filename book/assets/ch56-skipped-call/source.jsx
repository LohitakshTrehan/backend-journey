const PRICES = [4000, 4999, 5000, 6000];
const usd = c => `$${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;
const says = c => c === 0 ? 'free' : usd(c);
const standard = c => c >= 5000 ? 0 : 599;
// edited: this side's caller answers 0 itself from $50, and asks nobody (Break it 1's line, in the parent or in Checkout)
const ship = (edited, express, c) => { const asked = !(edited && c >= 5000); return { asked, pays: !asked ? 0 : express ? 1499 : standard(c) }; };
export default () => {
const [step, setStep] = useState('after');
const [price, setPrice] = useState(6000);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const mono = 'ui-monospace, SFMono-Regular, Menlo, monospace', edited = step !== 'before', both = step === 'both', std = ship(edited, false, price), exp = ship(edited, true, price), wrong = exp.pays !== 1499, std2 = ship(both, false, price), exp2 = ship(both, true, price);
const box = (x, y, w, h, color) => <rect x={x} y={y} width={w} height={h} rx='8' fill={color ? color : 'none'} fillOpacity='0.12' stroke={color ? color : edge} strokeWidth={color ? 2 : 1.25}/>;
const call = (x, made, color) => made ? <path d={`M${x} 168V230`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#ship-arrow)'/> : <path d={`M${x} 169V231`} fill='none' stroke={color} strokeWidth='1.5' strokeDasharray='4 5'/>;
const pays = (x, w, words, isBad) => <g><rect x={x} y='310' width={w} height='34' rx='8' fill={isBad ? bad : tint} fillOpacity={isBad ? 0.12 : 1} stroke={isBad ? bad : 'none'} strokeWidth='2'/><text x={x + w / 2} y='332' textAnchor='middle' fontWeight='600' fill={ink}>{words}</text></g>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 366' role='img' aria-label='One edit in the parent, and express orders of $50 and over ship free' fontSize='13'>
<defs><marker id='ship-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>One edit in the parent, and express orders of $50 and over ship free</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>What one order pays to ship, by its price after discounts. A dashed line is a call that isn't made.</text>
<g data-claude-anchor='inheritance'><text data-claude-text-id='inheritance' x='24' y='84' fontWeight='600' fill={ink}>Inheritance</text>
{box(24, 96, 464, 72, edited ? accent : '')}<text data-claude-text-id='parent' x='40' y='119' fontWeight='600' fill={ink}>OrderProcessor, the parent</text><text x='472' y='119' textAnchor='end' fontSize='12' fill={ink}>{`afterDiscount: ${price} (${usd(price)})`}</text>
<text x='40' y='149' fontSize='12' fontFamily={mono} fill={ink}>{edited && <tspan fontWeight='700'>{'afterDiscount >= 5000 ? 0 : '}</tspan>}<tspan>{'shippingCents(afterDiscount)'}</tspan></text>
{call(134, std.asked, quiet)}<text x='146' y='204' fontSize='12' fill={ink}>{std.asked ? 'called' : 'not called'}</text>
{call(378, exp.asked, bad)}<text x='390' y='204' fontSize='12' fontWeight={exp.asked ? 400 : 600} fill={ink}>{exp.asked ? 'called' : 'not called'}</text>
{box(24, 232, 220, 62, '')}<text data-claude-text-id='own' x='134' y='257' textAnchor='middle' fontWeight='600' fill={ink}>The parent's answer</text><text data-claude-text-id='own-says' x='134' y='278' textAnchor='middle' fill={ink}>free from $50, else $5.99</text>
{box(268, 232, 220, 62, '')}<text data-claude-text-id='sub' x='378' y='257' textAnchor='middle' fontWeight='600' fill={ink}>The subclass's answer</text><text data-claude-text-id='sub-says' x='378' y='278' textAnchor='middle' fill={ink}>always $14.99</text>
{pays(24, 220, `Standard order: ${says(std.pays)}`, false)}{pays(268, 220, `Express order: ${says(exp.pays)}`, wrong)}</g>
<g data-claude-anchor='composition'><text x='520' y='84' fontWeight='600' fill={ink}>{both ? 'Composition, edited too' : edited ? 'Composition, not edited' : 'Composition'}</text>
{box(520, 96, 216, 72, both ? accent : '')}<text data-claude-text-id='checkout' x='628' y='127' textAnchor='middle' fontWeight='600' fill={ink}>Checkout</text><text x='628' y='148' textAnchor='middle' fill={ink}>{both ? '0 from $50, else asks' : 'asks the order\'s policy'}</text>
{call(571, std2.asked, quiet)}{call(685, exp2.asked, bad)}{!exp2.asked && <text data-claude-text-id='not-asked' x='628' y='204' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>not called</text>}
{box(520, 232, 102, 62, '')}<text data-claude-text-id='standard' x='571' y='251' textAnchor='middle' fontWeight='600' fill={ink}>Standard</text><text data-claude-text-id='standard-1' x='571' y='269' textAnchor='middle' fontSize='12' fill={ink}>free from $50,</text><text data-claude-text-id='standard-2' x='571' y='285' textAnchor='middle' fontSize='12' fill={ink}>else $5.99</text>
{box(634, 232, 102, 62, '')}<text data-claude-text-id='express' x='685' y='251' textAnchor='middle' fontWeight='600' fill={ink}>Express</text><text data-claude-text-id='express-1' x='685' y='269' textAnchor='middle' fontSize='12' fill={ink}>always</text><text data-claude-text-id='express-2' x='685' y='285' textAnchor='middle' fontSize='12' fill={ink}>$14.99</text>
{pays(520, 102, says(std2.pays), false)}{pays(634, 102, says(exp2.pays), exp2.pays !== 1499)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${both ? 'On both sides' : 'With inheritance'}, standard: ${says(std.pays)}. Express: ${says(exp.pays)}${wrong ? ', and it should be $14.99' : ''}.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={step === 'before'} style={btn(step === 'before')} onClick={() => setStep('before')}>Before the edit</button>
<button type='button' aria-pressed={step === 'after'} style={btn(step === 'after')} onClick={() => setStep('after')}>After the edit</button>
<button type='button' aria-pressed={both} style={btn(both)} onClick={() => setStep('both')}>Edit Checkout too</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}><span data-claude-text-id='price'>Price after discounts</span>{PRICES.map(p => <button key={p} type='button' aria-pressed={p === price} style={btn(p === price)} onClick={() => setPrice(p)}>{usd(p)}</button>)}</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{!edited && <span data-claude-text-id='say-before'>The parent makes the call for every order. An express order goes to an ExpressOrderProcessor object, so Java runs that class's version.</span>}
{step === 'after' && price >= 5000 && <span data-claude-text-id='say-skipped'>The parent answers 0 by itself, so nobody asks the subclass, which still says $14.99. On the right, the $50 rule is the standard policy's own, so an edit to that rule can't reach express.</span>}
{both && price >= 5000 && <span data-claude-text-id='say-both'>The same shortcut in Checkout does the same harm: the express policy still says $14.99, and nobody asks it. Composition keeps an edit to one rule away from the others, but it can't help when the caller stops asking.</span>}
{edited && price < 5000 && <span data-claude-text-id='say-small'>Below $50 an edited line still makes the call, so nothing changes. A test that tried only a small express order would pass.</span>}
</div>
</div>
</div>;
};
