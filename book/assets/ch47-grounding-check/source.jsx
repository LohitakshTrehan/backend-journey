const yes = t => ({ y: true, t: `Yes${t}` }), no = t => ({ y: false, t: `No${t}` });
const SAYS = [
{ id: 'month', say: 'The premium is $612 a month [1].', right: false, a: [no(', it makes a claim'), yes(', source 1'), yes(', 1 of 2: premium'), yes(', 612')], head: 'Shown, and wrong: the source says a year' },
{ id: 'date', say: 'It renews on June 1, 2027 [1].', right: true, a: [no(', it makes a claim'), yes(', source 1'), yes(', 2 of 3: renews, 2027'), yes(', as a date: 2027-06-01')], head: 'Shown, and right' },
{ id: 'year', say: 'It renews in 2030 [1].', right: false, a: [no(', it makes a claim'), yes(', source 1'), yes(', 1 of 2: renews'), no(', there\'s no 2030')], head: 'Refused: 2030 isn\'t in the source' },
{ id: 'bare', say: 'It renews on June 1, 2027.', right: true, a: [no(', it makes a claim'), no(', it cites nothing')], head: 'Refused, though it\'s right: it cites nothing' },
{ id: 'more', say: 'The note doesn\'t say the price, but it renews in 2030.', right: false, a: [no(', it goes on to a claim'), no(', it cites nothing')], head: 'Refused: it says more, and cites nothing' },
{ id: 'none', say: 'The notes don\'t cover cancellation.', right: true, a: [yes(', and nothing else')], head: 'Shown: it claims nothing that needs a source' }];
const shown = s => s.a.at(-1).y;
export default () => {
const [id, setId] = useState('month');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const s = SAYS.find(x => x.id === id), last = s.a.length - 1, ok = shown(s), slip = ok && !s.right, color = slip ? bad : accent;
const Y = i => 176 + i * 46, dim = i => i <= last ? 1 : 0.25;
const reply = i => { const a = s.a.at(i); return i <= last ? <text x='352' y={Y(i) + 23} fontWeight={i === last ? 600 : 400} fill={ink}>{a.t}</text> : <text x='352' y={Y(i) + 23} fill={ink}>{'not asked'}</text>; };
const row = i => <rect x='24' y={Y(i)} width='314' height='36' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 10px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 378' role='img' aria-label="The check compares words and numbers; it doesn't read" fontSize='13'>
<defs><marker id='ground-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The check compares words and numbers; it doesn't read</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One sentence of an answer goes down four questions, until one of them settles it.</text>
<g data-claude-anchor='source'><rect x='24' y='68' width='712' height='36' rx='8' fill={tint}/><text data-claude-text-id='source-name' x='38' y='91' fontWeight='600' fill={ink}>Source 1</text><text data-claude-text-id='source-text' x='112' y='91' fill={ink}>Car insurance. Renews on 2027-06-01. The premium is $612 a year.</text></g>
<g data-claude-anchor='sentence'><rect x='24' y='116' width='712' height='40' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/><text data-claude-text-id='sentence-name' x='38' y='141' fontWeight='600' fill={ink}>Sentence</text><text x='112' y='141' fill={ink}>{s.say}</text></g>
<g data-claude-anchor='q-refusal'>{row(0)}<text data-claude-text-id='q1' x='38' y={Y(0) + 23} fill={ink}>1. Only says the notes don't cover it?</text>{reply(0)}</g>
<g data-claude-anchor='q-cites' opacity={dim(1)}>{row(1)}<text data-claude-text-id='q2' x='38' y={Y(1) + 23} fill={ink}>2. Cites a source that exists?</text>{reply(1)}</g>
<g data-claude-anchor='q-words' opacity={dim(2)}>{row(2)}<text data-claude-text-id='q3' x='38' y={Y(2) + 23} fill={ink}>3. At least half its content words there?</text>{reply(2)}</g>
<g data-claude-anchor='q-numbers' opacity={dim(3)}>{row(3)}<text data-claude-text-id='q4' x='38' y={Y(3) + 23} fill={ink}>4. Every number there?</text>{reply(3)}</g>
<g data-claude-anchor='verdict'><path d={`M562 ${Y(last) + 18}H598`} stroke={quiet} strokeWidth='1.5' markerEnd='url(#ground-arrow)'/><rect x='600' y={Y(last) - 8} width='136' height='52' rx='8' fill={color} fillOpacity='0.14' stroke={color} strokeWidth='2'/><text x='668' y={Y(last) + 14} textAnchor='middle' fontWeight='600' fill={ink}>{ok ? 'Shown' : 'Refused'}</text><text x='668' y={Y(last) + 32} textAnchor='middle' fontSize='12' fill={ink}>{ok ? (s.right ? 'and it\'s right' : 'and it\'s wrong') : s.right ? 'though it\'s right' : 'and it was wrong'}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{s.head}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{SAYS.map(x => <button key={x.id} type='button' aria-pressed={x.id === id} style={btn(x.id === id)} onClick={() => setId(x.id)}>{x.say}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'date' && <span data-claude-text-id='say-date'>The word june isn't there, but two words of three are enough. June 1, 2027 and 2027-06-01 are read as the same date.</span>}
{id === 'year' && <span data-claude-text-id='say-year'>Half the words are enough for question 3, so only the number gives this one away.</span>}
{id === 'bare' && <span data-claude-text-id='say-bare'>The check won't guess where a fact came from. The model has to say.</span>}
{id === 'more' && <span data-claude-text-id='say-more'>Its first half alone would pass question 1. The second half makes a claim, so it needs a source like any other.</span>}
{id === 'none' && <span data-claude-text-id='say-none'>A sentence that says only this skips the other three questions.</span>}
{id === 'month' && <span data-claude-text-id='say-month'>Both premium and 612 are in the source, and the check doesn't look at units. Catching this one takes a reader.</span>}
</div>
</div>
</div>;
};
