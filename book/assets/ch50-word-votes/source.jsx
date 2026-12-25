const BIAS = -2.6394664859654435, LINE = 0.4909235694034203;
const WORDS = [
{ word: 'call', idf: 3.3232167113372273, weight: 4.68159282465764 },
{ word: 'me', idf: 3.101887493753257, weight: -2.440574949445226 },
{ word: 'when', idf: 3.9103993291053043, weight: -0.9249956976412406 },
{ word: 'you', idf: 2.2326934455422007, weight: -0.1425363368338107 },
{ word: 'are', idf: 3.5195330204182924, weight: -0.1316628290917484 },
{ word: 'free', idf: 4.1486013442937155, weight: 3.233198424628348 },
{ word: 'now', idf: 3.4417553193756083, weight: 2.3206242629795786 },
{ word: 'prize', idf: 5.099983395979141, weight: 2.167886012240236 }];
const votes = on => { const size = Math.hypot(...WORDS.filter(w => on.includes(w.word)).map(w => w.idf)); return WORDS.map(w => { const used = on.includes(w.word), value = used ? w.idf / size : 0; return { ...w, used, value, vote: value * w.weight }; }); };
const total = on => votes(on).reduce((a, v) => a + v.vote, BIAS);
const sigmoid = z => 1 / (1 + Math.exp(-z));
const signed = (v, d) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(d)}`;
const shown = p => p.toFixed(Math.abs(p - LINE) < 0.005 ? 4 : 2);
const minus = v => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
export default () => {
const [on, setOn] = useState(['call', 'me', 'when', 'you', 'are', 'free']);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const list = votes(on), z = total(on), p = sigmoid(z), spam = p >= LINE;
const C = 330, B = v => C + v * 26, SX = v => 640 + v * 16, SY = v => 262 - v * 134;
const bar = (v, y) => <g><rect x={Math.min(C, B(v))} y={y - 13} width={Math.abs(v) * 26} height='17' fill={v > 0 ? accent : tint} fillOpacity={v > 0 ? 0.16 : 1} stroke={v > 0 ? accent : edge} strokeWidth={v > 0 ? 2 : 1.25}/><text x={B(v) + (v < 0 ? -7 : 7)} y={y} textAnchor={v < 0 ? 'end' : 'start'} fontSize='12' fill={ink}>{signed(v, 2)}</text></g>;
const curve = Array.from({ length: 49 }, (_, i) => -6 + i * 0.25).map((v, i) => `${i ? 'L' : 'M'}${SX(v)} ${SY(sigmoid(v)).toFixed(1)}`).join('');
const flip = w => setOn(on.includes(w) ? on.filter(o => o !== w) : WORDS.map(v => v.word).filter(v => v === w || on.includes(v)));
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 360' role='img' aria-label='Each word votes, and the sigmoid turns the total into a probability' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each word votes, and the sigmoid turns the total into a probability</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Weights from the lab's trained model. A bar to the right votes for spam, one to the left for ham.</text>
<g data-claude-anchor='votes'><text data-claude-text-id='h-word' x='24' y='84' fontSize='12' fill={quiet}>word</text><text data-claude-text-id='h-value' x='124' y='84' textAnchor='end' fontSize='12' fill={quiet}>value</text><text data-claude-text-id='h-weight' x='196' y='84' textAnchor='end' fontSize='12' fill={quiet}>× weight</text><text data-claude-text-id='h-vote' x={C} y='84' textAnchor='middle' fontSize='12' fill={quiet}>= vote</text>
<path d={`M${C} 94V340`} stroke={edge} strokeWidth='1.25'/>
{list.map((v, i) => { const y = 112 + i * 24; return <g key={v.word} opacity={v.used ? 1 : 0.35}><text x='24' y={y} fill={ink}>{v.word}</text>{v.used && <text x='124' y={y} textAnchor='end' fill={ink}>{v.value.toFixed(3)}</text>}<text x='196' y={y} textAnchor='end' fill={ink}>{minus(v.weight)}</text>{v.used && bar(v.vote, y)}</g>; })}
<text data-claude-text-id='bias' x='24' y='304' fill={ink}>b, the bias</text>{bar(BIAS, 304)}
<path d='M24 314H480' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='total' x='24' y='334' fontWeight='600' fill={ink}>z, the total</text>{bar(z, 334)}</g>
<g data-claude-anchor='sigmoid'><text data-claude-text-id='curve' x='544' y='84' fontWeight='600' fill={ink}>The sigmoid</text>
<path d={`M544 ${SY(0)}H736M544 ${SY(1)}H736`} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='one' x='536' y={SY(1) + 4} textAnchor='end' fontSize='12' fill={quiet}>1</text><text data-claude-text-id='zero' x='536' y={SY(0) + 4} textAnchor='end' fontSize='12' fill={quiet}>0</text>
<path d={`M528 ${SY(LINE)}H736`} stroke={quiet} strokeWidth='1.5' strokeDasharray='4 3'/><text data-claude-text-id='cutoff' x='528' y={SY(LINE) - 7} fontSize='12' fill={ink}>spam from 0.4909</text>
<path d={curve} fill='none' stroke={quiet} strokeWidth='1.5'/><path d={`M${SX(z)} ${SY(0)}V${SY(p)}`} stroke={accent} strokeWidth='2'/><circle cx={SX(z)} cy={SY(p)} r='6' fill={accent}/>
<text data-claude-text-id='z-low' x='544' y='280' fontSize='12' fill={quiet}>z = −6</text><text data-claude-text-id='z-mid' x='640' y='280' textAnchor='middle' fontSize='12' fill={quiet}>0</text><text data-claude-text-id='z-high' x='736' y='280' textAnchor='end' fontSize='12' fill={quiet}>6</text>
<text x='544' y='318' fill={ink}>{`z = ${minus(z)}`}</text><text x='544' y='338' fontWeight='600' fill={ink}>{`probability ${shown(p)}: ${spam ? 'spam' : 'ham'}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{on.length === 0 ? `No words: probability ${shown(p)}, ${spam ? 'spam' : 'ham'}` : `"${on.join(' ')}": probability ${shown(p)}, ${spam ? 'spam' : 'ham'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{WORDS.map(w => <button key={w.word} type='button' aria-pressed={on.includes(w.word)} style={btn(on.includes(w.word))} onClick={() => flip(w.word)}>{w.word}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{on.length === 0 ? <span data-claude-text-id='say-none'>Nothing votes, so z is the bias alone.</span> : <span data-claude-text-id='say-votes'>A word's value is its TF-IDF in this message. The values are scaled so that their squares add up to 1, so each word you add makes the others count for less.</span>}
</div>
</div>
</div>;
};
