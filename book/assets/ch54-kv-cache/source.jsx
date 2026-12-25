const FITS = 6, PROMPT = 3, STEPS = 6, WORDS = ['The', 'cat', 'sat', 'down', 'and', 'purred', 'until', 'dark'];
const simulate = cached => { let held = 0; return Array.from({ length: STEPS }, (_, s) => { const length = PROMPT + s, from = Math.max(0, length - FITS), kept = cached && held === length - 1 && held > 0 && length <= FITS ? held : 0; held = length - from; return { length, from, kept, computed: length - from - kept }; }); };
const total = (runs, s) => runs.slice(0, s + 1).reduce((sum, r) => sum + r.computed, 0);
export default () => {
const [s, setS] = useState(3);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const plain = simulate(false), cached = simulate(true), a = plain.at(s), b = cached.at(s), slid = b.from > 0;
const X = t => 24 + t * 89, W = 81;
const row = (run, y) => WORDS.slice(0, run.length).map((word, t) => { const gone = t < run.from, kept = !gone && t - run.from < run.kept, blue = !gone && !kept; return <g key={word} opacity={gone ? 0.45 : 1}><rect x={X(t)} y={y} width={W} height='38' rx='8' fill={blue ? accent : kept ? tint : 'none'} fillOpacity={blue ? 0.14 : 1} stroke={blue ? accent : edge} strokeWidth={blue ? 2 : 1.25} strokeDasharray={gone ? '4 4' : 'none'}/><text x={X(t) + W / 2} y={y + 24} textAnchor='middle' fontWeight={blue ? 600 : 400} fill={ink}>{word}</text></g>; });
const place = t => t < b.from ? 'dropped' : slid && t < b.length - 1 ? `was ${t - b.from + 1}, now ${t - b.from}` : `position ${t - b.from}`;
const arcs = b.kept > 0 ? Array.from({ length: b.kept }, (_, t) => { const x1 = X(b.kept) + W / 2, x2 = X(t) + W / 2, h = 12 + 7 * (b.kept - t); return <path key={t} d={`M${x1} 256C${x1} ${256 - h} ${x2} ${256 - h} ${x2} 256`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#cache-arrow)'/>; }) : null;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: `1px solid ${edge}`, background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 342' role='img' aria-label='After the prompt, the cache computes one token a step, until the window slides' fontSize='13'>
<defs><marker id='cache-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>After the prompt, the cache computes one token a step, until the window slides</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A window of 6 tokens, a prompt of 3. Blue is computed at this step, grey is kept.</text>
<g data-claude-anchor='places' fontSize='12'>{WORDS.slice(0, b.length).map((word, t) => <text key={word} x={X(t) + W / 2} y='88' textAnchor='middle' fill={slid && t >= b.from && t < b.length - 1 ? bad : quiet}>{place(t)}</text>)}</g>
<g data-claude-anchor='without'><text data-claude-text-id='without' x='24' y='122' fontWeight='600' fill={ink}>Without the cache</text><text x='736' y='122' textAnchor='end' fill={ink}>{`${a.computed} computed at this step, ${total(plain, s)} so far`}</text>{row(a, 132)}</g>
<g data-claude-anchor='with'><text data-claude-text-id='with' x='24' y='206' fontWeight='600' fill={ink}>With the cache</text><text x='736' y='206' textAnchor='end' fill={ink}>{`${b.computed} computed at this step, ${total(cached, s)} so far`}</text>{arcs}{row(b, 258)}</g>
{b.kept > 0 && <text data-claude-text-id='looks' x='24' y='320' fill={ink}>The new token's query is compared with every kept key, and with its own.</text>}{s === 0 && <text data-claude-text-id='prompt' x='24' y='320' fill={ink}>Nothing is kept yet: the whole prompt goes in.</text>}{slid && <text data-claude-text-id='rebuilt' x='24' y='320' fill={bad}>Thrown away and built again: the kept keys were made for the old positions.</text>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Step ${s + 1} of ${STEPS}: ${total(plain, s)} positions computed so far without the cache, ${total(cached, s)} with it`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}><button type='button' disabled={s === 0} style={btn(s === 0)} onClick={() => setS(s - 1)}>Back</button><button type='button' disabled={s === STEPS - 1} style={btn(s === STEPS - 1)} onClick={() => setS(s + 1)}>Next</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s === 0 && <span data-claude-text-id='say-1'>The prompt costs the same either way. The cache keeps its keys and values, and the model picks the next token.</span>}
{s > 0 && s < 4 && <span data-claude-text-id='say-2'>Without the cache, the earlier tokens' keys and values are computed again, and come out the same as before. With it, only the newest token is computed.</span>}
{s === 4 && <span data-claude-text-id='say-5'>The text is now 7 tokens and the window holds 6, so the first one drops out. Every token left moves down one position, and its key changes with it.</span>}
{s === 5 && <span data-claude-text-id='say-6'>The window slides again, so this step is a full pass too, and so is every one after it.</span>}
</div>
</div>
</div>;
};
