const WORDS = ['the', ' cache', ' caches', ' the', ' cached', ' cat'], NEW = ' teacher';
const start = word => [...word].map(c => ({ id: c.charCodeAt(0), s: c }));
const join = (tokens, m) => tokens.reduce((out, t) => { const last = out.at(-1); return last && last.id === m.left.id && t.id === m.right.id ? [...out.slice(0, -1), { id: m.id, s: last.s + t.s }] : [...out, t]; }, []);
const pairsOf = words => words.flatMap(w => w.slice(1).map((right, i) => ({ left: w.at(i), right }))).reduce((out, p) => { const same = q => q.left.id === p.left.id && q.right.id === p.right.id; return out.some(same) ? out.map(q => same(q) ? { ...q, n: q.n + 1 } : q) : [...out, { ...p, n: 1 }]; }, []).sort((a, b) => b.n - a.n || a.left.id - b.left.id || a.right.id - b.right.id);
const states = () => { let words = WORDS.map(start), fresh = start(NEW), merges = []; const all = [{ words, fresh, merges, pairs: pairsOf(words) }]; while (all.at(-1).pairs.at(0).n > 1) { const best = all.at(-1).pairs.at(0), m = { left: best.left, right: best.right, n: best.n, id: 256 + merges.length }; words = words.map(w => join(w, m)); fresh = join(fresh, m); merges = [...merges, m]; all.push({ words, fresh, merges, pairs: pairsOf(words) }); } return all; };
const ALL = states(), LAST = ALL.length - 1;
const dot = s => s.replaceAll(' ', '·');
const count = words => words.reduce((n, w) => n + w.length, 0);
export default () => {
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const now = ALL.at(step), C = 27, newest = 255 + step;
const word = (tokens, x, y, key) => { let at = 0; return <g key={key}>{tokens.map((t, i) => { const x0 = x + at * C, w = t.s.length * C - 3, hot = t.id === newest && step > 0; at += t.s.length; return <g key={i}><rect x={x0} y={y} width={w} height='32' rx='6' fill={hot ? accent : 'none'} fillOpacity='0.14' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/><text x={x0 + w / 2} y={y + 21} textAnchor='middle' fontSize='14' fill={ink}>{dot(t.s)}</text></g>; })}</g>; };
const xOf = (from, i) => 24 + WORDS.slice(from, i).reduce((n, w) => n + w.length * C + 10, 0);
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 374' role='img' aria-label='Common pieces become one token, one merge at a time' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Common pieces become one token, one merge at a time</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each box is a token. A dot is the space before a word. Blue is the newest merge.</text>
<g data-claude-anchor='text'><text data-claude-text-id='text-label' x='24' y='86' fontWeight='600' fill={ink}>The text it learns from</text>{now.words.map((w, i) => i < 3 ? word(w, xOf(0, i), 98, i) : word(w, xOf(3, i), 140, i))}</g>
<g data-claude-anchor='new-word'><text data-claude-text-id='new-label' x='24' y='206' fontWeight='600' fill={ink}>A word it never saw, cut with the same merges</text>{word(now.fresh, 24, 218, 'new')}</g>
<g data-claude-anchor='pairs'><text data-claude-text-id='pairs-label' x='536' y='86' fontWeight='600' fill={ink}>Most frequent pairs now</text>{now.pairs.slice(0, 3).map((p, i) => <g key={i}><text x='536' y={118 + i * 28} fontSize='14' fontWeight={i === 0 && p.n > 1 ? 600 : 400} fill={p.n > 1 ? ink : quiet}>{`${dot(p.left.s)} + ${dot(p.right.s)}`}</text><text x='736' y={118 + i * 28} textAnchor='end' fontWeight={i === 0 && p.n > 1 ? 600 : 400} fill={p.n > 1 ? ink : quiet}>{p.n === 1 ? 'once' : p.n === 2 ? 'twice' : `${p.n} times`}</text></g>)}{step === LAST && <text data-claude-text-id='stops' x='536' y='206' fill={ink}>No pair occurs twice: it stops.</text>}</g>
<g data-claude-anchor='merges'><text data-claude-text-id='merges-label' x='24' y='286' fontWeight='600' fill={ink}>The merges, in the order they were learned</text>{ALL.at(LAST).merges.map((m, i) => <g key={i} opacity={step > i ? 1 : 0.25}><rect x={24 + i * 119.6} y='298' width='114' height='50' rx='8' fill={step === i + 1 ? accent : 'none'} fillOpacity='0.14' stroke={step === i + 1 ? accent : edge} strokeWidth={step === i + 1 ? 2 : 1.25}/><text x={24 + i * 119.6 + 57} y='319' textAnchor='middle' fontWeight='600' fill={ink}>{dot(m.left.s + m.right.s)}</text><text x={24 + i * 119.6 + 57} y='338' textAnchor='middle' fontSize='12' fill={quiet}>{`${dot(m.left.s)} + ${dot(m.right.s)}`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step === 0 ? 'No merges' : step === 1 ? '1 merge' : `${step} merges`}: the text's 31 bytes are ${count(now.words)} tokens, and the new word's 8 are ${now.fresh.length}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={step === 0} style={btn(step === 0)} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={btn(step === LAST)} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next merge</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>It starts from single bytes, so any text can be cut into tokens, but every token is tiny. The pair h+e occurs most, so it merges first.</span>}
{step === 1 && <span data-claude-text-id='say-1'>Every h followed by an e became one token, in the new word too. Now ·+c and c+a tie at 4. The lab takes the pair whose left token has the smaller id: a space is 32, c is 99.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The new token can merge again: ·c+a is now the most frequent pair, and c+a on its own is gone.</span>}
{step === 3 && <span data-claude-text-id='say-3'>Four words now start with ·ca. Next, c+he and ·ca+c tie at 3. The smaller left id decides again: c is 99, and ·ca, the third new token, is 258.</span>}
{step === 4 && <span data-claude-text-id='say-4'>The text taught it che, and the new word has one too. Only one pair still occurs three times.</span>}
{step === 5 && <span data-claude-text-id='say-5'>The space and the five letters of cache are one token now. The pair t+he still occurs twice, so one merge is left.</span>}
{step === 6 && <span data-claude-text-id='say-6'>A new word replays these six merges in this order. In ·teacher only the first and the fourth find a pair, so it falls back to six smaller pieces.</span>}
</div>
</div>
</div>;
};
