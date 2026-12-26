const TAGS = ['work', 'health', 'family', 'finance', 'travel', 'home', 'errands', 'learning', 'ideas', 'urgent'];
const RIGHT = ['finance', 'urgent'];
const OPEN = '{"title": "Pay the electricity bill", "tags": [';
const STEPS = [
{ so: '', right: ['{'], wrong: [], banned: ['```json', 'Here is', 'Sure'], picked: '' },
{ so: OPEN, right: ['"'], wrong: [']'], banned: ['bills', '{', 'none'], picked: '' },
{ so: `${OPEN}"`, right: RIGHT, wrong: TAGS.filter(t => !RIGHT.includes(t)), banned: ['bills', 'money', 'electricity'], picked: '' },
{ so: `${OPEN}"`, right: RIGHT, wrong: TAGS.filter(t => !RIGHT.includes(t)), banned: ['bills', 'money', 'electricity'], picked: 'health' }
];
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const wide = w => Math.max(40, w.length * 7.9 + 18);
const place = words => words.reduce((out, w) => { const last = out.at(-1), x = last ? last.x + last.w + 8 : 24; return [...out, { word: w, x, w: wide(w) }]; }, []);
export default () => {
const [step, setStep] = useState(2);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const s = STEPS.at(step), end = STEPS.length - 1;
const chips = (words, y, kind) => place(words).map(({ word, x, w }) => { const hit = word === s.picked; return <g key={word}><rect x={x} y={y} width={w} height='32' rx='8' fill={hit ? bad : kind === 'right' ? accent : kind === 'banned' ? tint : 'none'} fillOpacity={hit || kind === 'right' ? 0.14 : 1} stroke={hit ? bad : kind === 'right' ? accent : edge} strokeWidth={hit || kind === 'right' ? 2 : 1.25}/><text x={x + w / 2} y={y + 21} textAnchor='middle' style={mono} textDecoration={kind === 'banned' ? 'line-through' : 'none'} fill={kind === 'banned' ? quiet : ink}>{word}</text></g>; });
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 348' role='img' aria-label='A schema bans what breaks the shape, and lets through what is wrong' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A schema bans what breaks the shape, and lets through what's wrong</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Choices for the next piece of the reply. Struck out: the schema gives it a chance of 0.</text>
<g data-claude-anchor='note'><text data-claude-text-id='note' x='24' y='86' fontWeight='600' fill={ink}>The note</text><text data-claude-text-id='note-text' x='128' y='86' fill={ink}>Pay the electricity bill tomorrow!! urgent</text></g>
<g data-claude-anchor='reply'><text data-claude-text-id='reply' x='24' y='112' fontWeight='600' fill={ink}>Reply so far</text>{s.so === '' && <text data-claude-text-id='empty' x='128' y='112' fill={quiet}>nothing yet</text>}<text x='128' y='112' style={mono} fill={ink}>{s.so}<tspan fill={bad} fontWeight='600'>{s.picked}</tspan></text></g>
<g data-claude-anchor='right'><text data-claude-text-id='right' x='24' y='148' fill={ink}>Allowed, and right for this note</text>{chips(s.right, 157, 'right')}</g>
<g data-claude-anchor='wrong'><text data-claude-text-id='wrong' x='24' y='215' fill={ink}>Allowed, and wrong for this note</text>{chips(s.wrong, 224, 'wrong')}{s.wrong.length === 0 && <text data-claude-text-id='no-wrong' x='24' y='244' fill={quiet}>nothing here</text>}</g>
<g data-claude-anchor='banned'><text data-claude-text-id='banned' x='24' y='282' fill={ink}>Banned by the schema, with everything else</text>{chips(s.banned, 291, 'banned')}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 0 && <span data-claude-text-id='is-0'>The reply can only open a JSON object</span>}{step === 1 && <span data-claude-text-id='is-1'>In the list of tags: a quote, or the end of the list</span>}{step === 2 && <span>{`${s.right.length + s.wrong.length} tags are allowed, and ${s.right.length} of them are right`}</span>}{step === 3 && <span data-claude-text-id='is-3'>health: allowed by the schema, and wrong</span>}</div>
<div style={{ display: 'flex', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(step === 0)} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={btn(step === end)} disabled={step === end} onClick={() => setStep(n => Math.min(end, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>Without a schema, every zero-shot model in the lab opened with a Markdown fence. With this one, a fence can't be written.</span>}
{step === 1 && <span data-claude-text-id='say-1'>The title is written, and the list of tags is open. Closing it at once would be allowed: the schema doesn't say a note needs a tag.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The schema knows the user's list, so bills can't be written. It knows nothing of the note. Drawn as whole words: a real token can be shorter.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Say the model picks it: the JSON stays valid. In the lab, gemma3:1b held to this schema wrote valid JSON for 99% of the notes, and the right tags for none.</span>}
</div>
</div>
</div>;
};
