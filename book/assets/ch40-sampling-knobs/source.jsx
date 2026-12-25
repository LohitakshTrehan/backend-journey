const DOOR = [['small', -1.17484], ['familiar', -2.3133], ['beautiful', -2.51039], ['woman', -2.51104], ['large', -2.51719], ['man', -2.60107], ['figure', -2.83376], ['strange', -3.27132], ['stranger', -4.07482], ['young', -4.39751]];
const CUP = [['coffee', -0.14227], ['tea', -2.10138], ['hot', -5.46104], ['black', -6.04061], ['instant', -6.83612], ['strong', -6.92214], ['lukewarm', -7.91008], ['herbal', -8.2675], ['steaming', -8.47592], ['chamomile', -9.40162]];
const shares = (scores, t) => { const e = scores.map(s => Math.exp((s - scores.at(0)) / t)), all = e.reduce((a, b) => a + b, 0); return e.map(x => x / all); };
const cutP = (probs, p) => { let sum = 0, n = 0; for (const x of probs) { sum += x; n += 1; if (sum >= p) break; } return p >= 1 ? probs.length : n; };
const draw = (list, t, k, p) => { const byK = list.slice(0, k).map(w => w.at(1)), n = cutP(shares(byK, 1), p), left = byK.slice(0, n), chance = t === 0 ? left.map((s, i) => i === 0 ? 1 : 0) : shares(left, t); return list.map((w, i) => ({ word: w.at(0), own: Math.exp(w.at(1)), chance: i < n ? chance.at(i) : 0, cut: i >= k ? 'k' : i >= n ? 'p' : '' })); };
const total = (list, k, i) => { const own = list.slice(0, k).map(w => Math.exp(w.at(1))), add = xs => xs.reduce((a, b) => a + b, 0); return i >= k - 1 ? 1 : add(own.slice(0, i + 1)) / add(own); };
const others = list => 1 - list.reduce((a, w) => a + Math.exp(w.at(1)), 0);
const pct = x => x === 1 ? '100%' : x >= 0.9995 ? 'over 99.9%' : x < 0.0005 ? 'under 0.1%' : `${(x * 100).toFixed(1)}%`;
export default () => {
const [open, setOpen] = useState(true);
const [t, setT] = useState(1);
const [k, setK] = useState(10);
const [p, setP] = useState(0.9);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const list = open ? DOOR : CUP, rows = draw(list, t, k, p), left = rows.filter(r => r.cut === '').length, first = rows.at(0), X = 118, W = 470, rest = others(list);
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const lab = off => ({ display: 'flex', alignItems: 'center', gap: 10, whiteSpace: 'nowrap', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 394' role='img' aria-label='Top-k and top-p cut the list; temperature reshapes what is left' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Top-k and top-p cut the list; temperature reshapes what's left</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Outline: the probability Gemma 4 E2B gave each next token. Blue: its chance of being drawn.</text>
{open ? <text data-claude-text-id='door' x='24' y='84' fontWeight='600' fill={ink}>She opened the door and saw a ...</text> : <text data-claude-text-id='cup' x='24' y='84' fontWeight='600' fill={ink}>She poured herself a cup of ...</text>}
<text data-claude-text-id='adds' x='736' y='84' textAnchor='end' fontSize='12' fill={quiet}>Top-p adds up shares of what top-k left</text>
<g data-claude-anchor='tokens'>{rows.map((r, i) => { const y = 98 + i * 25, own = r.own * W, bar = r.chance * W, out = r.cut !== '' || r.chance === 0; return <g key={r.word}><text x={X - 10} y={y + 14} textAnchor='end' fill={out ? quiet : ink}>{r.word}</text>{!out && <rect x={X} y={y} width={Math.max(1.5, bar)} height='19' rx='2' fill={accent} fillOpacity='0.75'/>}<rect x={X} y={y} width={Math.max(1.5, own)} height='19' rx='2' fill='none' stroke={quiet} strokeWidth='1.25'/><text x={X + Math.max(own, bar) + 10} y={y + 14} fill={out ? quiet : ink}>{r.cut === 'k' ? 'cut by top-k' : r.cut === 'p' ? 'cut by top-p' : r.chance === 0 ? 'never' : pct(r.chance)}</text>{i < left && <text x='736' y={y + 14} textAnchor='end' fontSize='12' fontWeight={i === left - 1 ? 600 : 400} fill={i === left - 1 ? ink : quiet}>{i === left - 1 ? `stops at ${pct(total(list, k, i))}` : pct(total(list, k, i))}</text>}</g>; })}<path d={`M${X} 92V379`} stroke={edge} strokeWidth='1.25'/></g>
<g data-claude-anchor='others'><text data-claude-text-id='others' x='108' y='368' textAnchor='end' fill={quiet}>all others</text><rect x={X} y='354' width={Math.max(1.5, rest * W)} height='19' rx='2' fill='none' stroke={quiet} strokeWidth='1.25'/><text x={X + Math.max(1.5, rest * W) + 10} y='368' fill={quiet}>{`${pct(rest)} together, cut by top-k`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{t === 0 ? `Always "${first.word}"` : left === 1 ? `Only "${first.word}" is left, so it is always drawn` : `${left} tokens can be drawn, "${first.word}" ${pct(first.chance)} of the time`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={open} style={btn(open)} onClick={() => setOpen(true)}>Saw a ...</button>
<button type='button' aria-pressed={!open} style={btn(!open)} onClick={() => setOpen(false)}>A cup of ...</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 22px', fontSize: 13, marginTop: 10 }}>
<label style={lab(false)}>{`Top-k: ${k}`}<input type='range' min='1' max='10' step='1' value={k} onChange={e => setK(Number(e.target.value))} style={{ width: 130 }}/></label>
<label style={lab(k === 1)}>{`Top-p: ${p.toFixed(2)}`}<input type='range' min='0.05' max='1' step='0.05' value={p} disabled={k === 1} onChange={e => setP(Number(e.target.value))} style={{ width: 130 }}/></label>
<label style={lab(left === 1)}>{`Temperature: ${t.toFixed(1)}`}<input type='range' min='0' max='2' step='0.1' value={t} disabled={left === 1} onChange={e => setT(Number(e.target.value))} style={{ width: 130 }}/></label>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{k === 1 && <span data-claude-text-id='say-k1'>Top-k left one token, so top-p has nothing to cut, and temperature has nothing to reshape.</span>}
{k > 1 && left === 1 && <span data-claude-text-id='say-one'>One token is left, so temperature has nothing to reshape.</span>}
{left > 1 && t === 0 && <span data-claude-text-id='say-zero'>Temperature 0 makes no draw. It takes the likeliest token, however close the next one is.</span>}
{left > 1 && t > 0 && t < 1 && <span data-claude-text-id='say-low'>Below 1, temperature widens the gaps, so the likeliest token gains and the others lose.</span>}
{left > 1 && t === 1 && <span data-claude-text-id='say-1'>At 1, the tokens that are left keep their proportions, and share out what the cut ones had.</span>}
{left > 1 && t > 1 && <span data-claude-text-id='say-high'>Above 1, temperature narrows the gaps, so less likely tokens gain. A token that was cut stays cut.</span>}
</div>
</div>
</div>;
};
