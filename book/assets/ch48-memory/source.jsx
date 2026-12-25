const GPU = 80e9, USE = 0.9, LAYERS = 32, NUMBERS = 128, BYTES = 2;
const TOKENS = [500, 1000, 2000, 4000, 8000, 16000, 32000];
const perToken = heads => 2 * LAYERS * heads * NUMBERS * BYTES;
const weights = bits => 16.06e9 * bits / 16;
const cacheTokens = (bits, heads) => Math.floor((GPU * USE - weights(bits)) / perToken(heads));
const people = (bits, heads, tokens) => Math.floor(cacheTokens(bits, heads) / tokens);
const size = b => b < 1e9 ? `${Math.round(b / 1e6)} MB` : b < 10e9 ? `${(b / 1e9).toFixed(2)} GB` : `${(b / 1e9).toFixed(1)} GB`;
const num = n => n.toLocaleString('en-US');
export default () => {
const [s, setS] = useState({ bits: 16, heads: 8, at: 4, last: 'none', was: 0, from: 0 });
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const tokens = TOKENS.at(s.at), fit = people(s.bits, s.heads, tokens), each = tokens * perToken(s.heads);
const X = b => 24 + b / 1e9 * 8.9, x1 = X(8e9), x2 = X(8e9 + weights(s.bits)), w = each / 1e9 * 8.9, x3 = x2 + fit * w, over = GPU * USE - weights(s.bits) - fit * each;
const set = (key, value) => { if (s.bits === value || s.heads === value) return; setS(p => ({ ...p, bits: key === 'bits' ? value : p.bits, heads: key === 'heads' ? value : p.heads, last: key, was: people(p.bits, p.heads, TOKENS.at(p.at)), from: 0 })); };
const slide = at => setS(p => ({ ...p, at, last: 'tokens', was: people(p.bits, p.heads, TOKENS.at(p.at)), from: TOKENS.at(p.at) }));
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 268' role='img' aria-label='The weights are paid for once; every conversation pays for its own cache' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The weights are paid for once; every conversation pays for its own cache</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>An H100's 80 GB, to scale, with a model of 8 billion weights. Each blue slice is one person's conversation.</text>
<rect x='24' y='104' width='712' height='76' fill='none' stroke={edge} strokeWidth='1.25'/>
<g data-claude-anchor='conversations'><text x={x2} y='92' fontWeight='600' fill={ink}>{`${num(fit)} conversations, ${size(each)} each`}</text><rect x={x2} y='104' width={fit * w} height='76' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>{w >= 3 && <path d={Array.from({ length: fit - 1 }, (_, i) => `M${(x2 + (i + 1) * w).toFixed(2)} 104V180`).join('')} fill='none' stroke={accent} strokeWidth='1'/>}{w < 3 && <text data-claude-text-id='too-thin' x={(x2 + x3) / 2} y='146' textAnchor='middle' fill={ink}>slices too thin to draw</text>}</g>
<g data-claude-anchor='kept-back'><rect x='24' y='104' width={x1 - 24} height='76' fill={tint} stroke={edge} strokeWidth='1.25'/><path d='M24.6 180V190' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='kept' x='24' y='204' fill={ink}>kept back</text><text data-claude-text-id='kept-size' x='24' y='221' fontSize='12' fill={quiet}>8 GB</text></g>
<g data-claude-anchor='weights'><rect x={x1} y='104' width={x2 - x1} height='76' fill='none' stroke={quiet} strokeWidth='1.5'/><path d={`M${x1} 180V190`} stroke={quiet} strokeWidth='1.5'/><text data-claude-text-id='weights' x={x1} y='204' fill={ink}>weights, once</text><text x={x1} y='221' fontSize='12' fill={quiet}>{`${Math.round(weights(s.bits) / 1e9)} GB`}</text></g>
{over > 5e8 && <g data-claude-anchor='left-over'><text x='736' y='204' textAnchor='end' fill={ink}>{`${size(over)} left over`}</text><text data-claude-text-id='left-why' x='736' y='221' textAnchor='end' fontSize='12' fill={quiet}>too little for one more</text></g>}
<g data-claude-anchor='scale'><path d='M24 236H736' stroke={edge} strokeWidth='1.25'/>{[0, 20, 40, 60, 80].map(g => <g key={g}><path d={`M${X(g * 1e9)} 232V236`} stroke={edge} strokeWidth='1.25'/><text x={X(g * 1e9)} y='252' textAnchor={g === 0 ? 'start' : g === 80 ? 'end' : 'middle'} fontSize='12' fill={quiet}>{g === 0 ? '0' : `${g} GB`}</text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${num(fit)} people fit, with ${num(tokens)} tokens each`}</div>
<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', fontSize: 13, whiteSpace: 'nowrap', marginBottom: 10 }}>{`Tokens in each conversation: ${num(tokens)}`}<input type='range' min='0' max='6' step='1' value={s.at} onChange={e => slide(Number(e.target.value))} style={{ width: 220 }}/></label>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={s.bits === 16} style={btn(s.bits === 16)} onClick={() => set('bits', 16)}>16-bit weights</button>
<button type='button' aria-pressed={s.bits === 4} style={{ ...btn(s.bits === 4), marginRight: 12 }} onClick={() => set('bits', 4)}>4-bit weights</button>
<button type='button' aria-pressed={s.heads === 8} style={btn(s.heads === 8)} onClick={() => set('heads', 8)}>8 key-value heads</button>
<button type='button' aria-pressed={s.heads === 32} style={btn(s.heads === 32)} onClick={() => set('heads', 32)}>32 key-value heads</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
<span>{`Each conversation takes ${size(each)}: ${num(tokens)} tokens, at ${perToken(s.heads) / 1024} KiB a token. `}</span>
{s.last === 'none' && <span data-claude-text-id='say-none'>The weights take the same 16 GB for one person or for all 53.</span>}
{s.last === 'tokens' && <span>{`Before, at ${num(s.from)} tokens each, ${num(s.was)} people fit.`}</span>}
{s.last === 'bits' && <span>{s.bits === 4 ? `Smaller weights give 12 GB back, once: ${num(s.was)} fit before.` : `Bigger weights take 12 GB more, once: ${num(s.was)} fit before.`}</span>}
{s.last === 'heads' && <span>{s.heads === 32 ? `That's 4 times as much as with the 8 that Llama 3.1 8B keeps, when ${num(s.was)} fit.` : `That's a quarter of what 32 key-value heads need, when ${num(s.was)} fit.`}</span>}
</div>
</div>
</div>;
};
