const VARY = [3, 8, 2, 4, 6, 2], SAME = [4, 4, 4, 4, 4, 4], SLOTS = 3;
const letter = i => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.charAt(i);
const fixed = lens => { const cols = []; for (let from = 0; from < lens.length; from += SLOTS) { const longest = Math.max(...lens.slice(from, from + SLOTS)); for (let pass = 0; pass < longest; pass += 1) cols.push(Array.from({ length: SLOTS }, (_, r) => from + r < lens.length && pass < lens.at(from + r) ? { i: from + r, first: pass === 0 } : null)); } return cols; };
const continuous = lens => { const cols = []; let slots = Array.from({ length: SLOTS }, () => null), next = 0, todo = lens.reduce((a, b) => a + b, 0); while (todo > 0) { slots = slots.map(s => { if (s !== null && s.left > 0) return { ...s, first: false }; if (next === lens.length) return null; next += 1; return { i: next - 1, left: lens.at(next - 1), first: true }; }); cols.push(slots.map(s => s === null ? null : { i: s.i, first: s.first })); todo -= slots.filter(s => s !== null).length; slots = slots.map(s => s === null ? null : { ...s, left: s.left - 1 }); } return cols; };
const holes = cols => cols.flat().filter(c => c === null).length;
const and = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
const names = cells => and(cells.map(c => letter(c.i)));
const finished = (cols, lens, step) => lens.filter((n, i) => cols.slice(0, step).flat().filter(c => c !== null && c.i === i).length === n).length;
const waiting = (cols, lens, step) => { const seen = cols.slice(0, step).flat().filter(c => c !== null).map(c => c.i), left = lens.map((_, i) => i).filter(i => !seen.includes(i)); return left.length === 0 ? 'nobody is waiting' : `waiting: ${left.map(letter).join(', ')}`; };
const sayFixed = (cols, k) => { const on = cols.at(k).filter(c => c !== null); if (on.every(c => c.first)) return `Fixed takes ${names(on)}, and they all start together.`; let from = k; while (cols.at(from).some(c => c !== null && !c.first)) from -= 1; const gone = cols.at(from).filter(c => c !== null && !on.some(o => o.i === c.i)); return gone.length === 0 ? `Fixed: ${names(on)} write a token each.` : gone.length === 1 ? `Fixed: ${names(gone)} has finished, and its slot stays empty.` : `Fixed: ${names(gone)} have finished, and their slots stay empty.`; };
const sayContinuous = (cols, k) => { if (k >= cols.length) return `Continuous finished everything in ${cols.length} passes.`; const col = cols.at(k), joined = col.map((c, r) => ({ c, r })).filter(x => x.c !== null && x.c.first); if (joined.length > 0) return `Continuous: ${and(joined.map(x => `${letter(x.c.i)} takes ${letter(cols.at(k - 1).at(x.r).i)}'s slot`))}, in the very next pass.`; const on = col.filter(c => c !== null); return on.length < SLOTS ? `Continuous: ${on.length === SLOTS - 1 ? 'a slot is' : 'two slots are'} empty, but only because nobody is waiting.` : `Continuous: ${names(on)} write a token each.`; };
export default () => {
const [vary, setVary] = useState(true);
const [step, setStep] = useState(14);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const lens = vary ? VARY : SAME, F = fixed(lens), C = continuous(lens), last = Math.max(F.length, C.length);
const X = k => 70 + k * 45, hole = F.findIndex(col => col.includes(null)), row = hole < 0 ? 0 : F.at(hole).indexOf(null);
const grid = (cols, y) => cols.map((col, k) => <g key={k} opacity={step > k ? 1 : 0.25}>{col.map((c, r) => <g key={r}><rect x={X(k)} y={y + r * 34} width='43' height='30' rx='6' fill={c === null ? tint : c.first ? accent : 'none'} fillOpacity={c !== null && c.first ? 0.16 : 1} stroke={c === null ? 'none' : c.first ? accent : edge} strokeWidth={c !== null && c.first ? 2 : 1.25}/>{c !== null && <text x={X(k) + 21.5} y={y + r * 34 + 20} textAnchor='middle' fontWeight={c.first ? 600 : 400} fill={ink}>{letter(c.i)}</text>}</g>)}</g>);
const btn = (o, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 392' role='img' aria-label='A fixed batch waits for its longest answer; a continuous one lets the next in at once' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A fixed batch waits for its longest answer; a continuous one lets the next in at once</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Six requests, A to F, wait at the start for three slots. A column is one pass, and each letter is one token written.</text>
<text data-claude-text-id='subtitle-2' x='24' y='68' fill={quiet}>Blue also reads its prompt: a longer pass in the lab, but every pass is drawn the same here.</text>
<g data-claude-anchor='fixed'><text data-claude-text-id='fixed' x='24' y='102' fontWeight='600' fill={ink}>Fixed</text><text data-claude-text-id='fixed-how' x='68' y='102' fill={quiet}>takes three, and the next three when all of those are done</text>{step < last && <text x='736' y='102' textAnchor='end' fill={ink}>{waiting(F, lens, step)}</text>}
<text data-claude-text-id='f1' x='24' y='134' fontSize='12' fill={quiet}>slot 1</text><text data-claude-text-id='f2' x='24' y='168' fontSize='12' fill={quiet}>slot 2</text><text data-claude-text-id='f3' x='24' y='202' fontSize='12' fill={quiet}>slot 3</text>
{grid(F, 114)}{hole >= 0 && <text data-claude-text-id='empty' x={X(hole) + 21.5} y={114 + row * 34 + 19} textAnchor='middle' fontSize='12' fill={ink} opacity={step > hole ? 1 : 0.25}>empty</text>}<text data-claude-text-id='fixed-done' x={X(F.length) + 4} y='168' fontSize='12' fill={ink} opacity={step >= F.length ? 1 : 0.25}>done</text></g>
<g data-claude-anchor='continuous'><text data-claude-text-id='continuous' x='24' y='248' fontWeight='600' fill={ink}>Continuous</text><text data-claude-text-id='continuous-how' x='106' y='248' fill={quiet}>decides again before every pass</text>{step < last && <text x='736' y='248' textAnchor='end' fill={ink}>{waiting(C, lens, step)}</text>}
<text data-claude-text-id='c1' x='24' y='280' fontSize='12' fill={quiet}>slot 1</text><text data-claude-text-id='c2' x='24' y='314' fontSize='12' fill={quiet}>slot 2</text><text data-claude-text-id='c3' x='24' y='348' fontSize='12' fill={quiet}>slot 3</text>
{grid(C, 260)}<text data-claude-text-id='continuous-done' x={X(C.length) + 4} y='314' fontSize='12' fill={ink} opacity={step >= C.length ? 1 : 0.25}>done</text></g>
<g data-claude-anchor='passes' fontSize='12'><text data-claude-text-id='pass' x='24' y='378' fill={quiet}>pass</text>{Array.from({ length: last }, (_, k) => <text key={k} x={X(k) + 21.5} y='378' textAnchor='middle' fontWeight={k === step - 1 && step < last ? 600 : 400} fill={k === step - 1 && step < last ? ink : quiet}>{k + 1}</text>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === last ? `Fixed: ${F.length} passes, ${holes(F)} empty squares. Continuous: ${C.length} passes, ${holes(C)} empty.` : step === 0 ? 'Before the first pass, all six are waiting' : `After ${step} ${step === 1 ? 'pass' : 'passes'}: fixed has finished ${finished(F, lens, step)} of 6 answers, continuous ${finished(C, lens, step)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={vary} style={btn(vary, false)} onClick={() => { setVary(true); setStep(fixed(VARY).length); }}>Lengths vary</button>
<button type='button' aria-pressed={!vary} style={btn(!vary, false)} onClick={() => { setVary(false); setStep(fixed(SAME).length); }}>All the same length</button>
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={step === 0} style={btn(false, step === 0)} onClick={() => setStep(0)}>Start again</button>
<button type='button' disabled={step === 0} style={btn(false, step === 0)} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === last} style={btn(false, step === last)} onClick={() => setStep(n => Math.min(last, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === last && vary && <span data-claude-text-id='say-vary'>Fixed keeps a finished answer's slot empty until the longest one ends. Continuous fills it in the next pass, and has an empty one only when nobody is left waiting.</span>}
{step === last && !vary && <span data-claude-text-id='say-same'>When every answer is equally long, the three in a batch finish together, so no slot is ever empty, and the two servers do the same work.</span>}
{step === 0 && <span data-claude-text-id='say-start'>Both servers have the same six requests, oldest first, and the same three slots.</span>}
{step === 1 && <span data-claude-text-id='say-first'>Both take A, B and C, read their prompts, and write a first token for each.</span>}
{step > 1 && step < last && <span>{`${sayFixed(F, step - 1)} ${sayContinuous(C, step - 1)}`}</span>}
</div>
</div>
</div>;
};
