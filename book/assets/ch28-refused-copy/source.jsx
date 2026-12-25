const COPIES = [1, 2, 3];
const asked = (config, step, copy) => step === 0 ? config !== 'off' || copy < 3 : step === 1 ? config === 'off' ? copy === 3 : config === 'zero' && copy === 1 : false;
const out = (config, step) => config === 'on' && step < 2;
const state = (config, step, copy) => out(config, step) ? step === 0 ? `503 to ${copy === 3 ? 'both lists' : 'a list'}: out for 10 s` : 'out for 9 more seconds' : config === 'on' ? 'back in: the 10 s are over' : !asked(config, step, copy) ? 'in rotation' : step === 1 ? '201 to the save' : config === 'zero' ? '503 to both lists, still in' : '503 to a list, still in';
export default () => {
const [config, setConfig] = useState('on');
const [step, setStep] = useState(1);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const Y = i => 76 + i * 74, H = 58, on = config === 'on', zero = config === 'zero';
const frame = (x, y, w, color) => <rect x={x} y={y} width={w} height={H} rx='8' fill={color === '' ? 'none' : color} fillOpacity='0.12' stroke={color === '' ? edge : color} strokeWidth={color === '' ? 1.25 : 2}/>;
const dim = i => i > step ? 0.25 : 1;
const btn = (off, chosen) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: chosen ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: chosen ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 306' role='img' aria-label="nginx's configuration decides whether a refusal counts as a broken copy" fontSize='13'>
<defs><marker id='next-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>nginx's configuration decides whether a refusal counts as a broken copy</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Three healthy copies, each full for lists, each with slots kept for saves. Read down the left side.</text>
<g data-claude-anchor='moment-1' opacity={dim(0)}>{frame(24, Y(0), 236, step === 0 ? accent : '')}<text data-claude-text-id='m1' x='40' y={Y(0) + 24} fontWeight='600' fill={ink}>1 · Two lists arrive</text><text x='40' y={Y(0) + 44} fontSize='12' fill={ink}>{on ? 'a 503, then a 502 from nginx' : zero ? '503, after three tries each' : '503, after one try each'}</text></g>
<g data-claude-anchor='moment-2' opacity={dim(1)}>{frame(24, Y(1), 236, step > 0 && on ? bad : step === 1 ? accent : '')}<text data-claude-text-id='m2' x='40' y={Y(1) + 24} fontWeight='600' fill={ink}>2 · A save, a second later</text><text x='40' y={Y(1) + 44} fontSize='12' fill={ink}>{on ? '502 from nginx: nowhere to go' : '201: a copy had a slot for it'}</text></g>
<g data-claude-anchor='moment-3' opacity={dim(2)}>{frame(24, Y(2), 236, step === 2 ? accent : '')}<text data-claude-text-id='m3' x='40' y={Y(2) + 24} fontWeight='600' fill={ink}>3 · Ten seconds later</text><text x='40' y={Y(2) + 44} fontSize='12' fill={ink}>{on ? 'back in, until the next refusals' : 'no copy was ever out'}</text></g>
{step < 2 && <path d={`M260 ${Y(step) + H / 2}L318 ${Y(1) + H / 2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#next-arrow)'/>}
<g data-claude-anchor='nginx'>{frame(320, Y(1), 130, '')}<text data-claude-text-id='nginx' x='385' y={Y(1) + 24} textAnchor='middle' fontWeight='600' fill={ink}>nginx</text><text x='385' y={Y(1) + 44} textAnchor='middle' fontSize='12' fill={ink}>{on && step === 1 ? 'no live upstreams' : on && step === 0 ? '3 failed attempts' : '3 copies to use'}</text></g>
<g data-claude-anchor='copies'>{COPIES.map((c, i) => <g key={c}>{frame(520, Y(i), 216, out(config, step) ? bad : step === 1 && asked(config, step, c) ? accent : '')}<text x='536' y={Y(i) + 24} fontWeight='600' fill={ink}>{`copy ${c}`}</text><text x='536' y={Y(i) + 44} fontSize='12' fill={ink}>{state(config, step, c)}</text>{asked(config, step, c) && <path d={`M450 ${Y(1) + H / 2}L518 ${Y(i) + H / 2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#next-arrow)'/>}</g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{on ? step === 0 ? 'Two refused lists, and nginx has no copy left' : step === 1 ? 'The save gets a 502, though every copy had a slot for it' : 'All three are back, until they refuse more lists' : step === 0 ? zero ? 'Six 503s for two lists, and every copy stays in' : 'Two 503s for two lists, and every copy stays in' : step === 1 ? 'The save gets its 201' : 'Every copy stayed in rotation all along'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={on} style={btn(false, on)} onClick={() => setConfig('on')}>503 listed</button>
<button type='button' aria-pressed={config === 'off'} style={btn(false, config === 'off')} onClick={() => setConfig('off')}>503 not listed</button>
<button type='button' aria-pressed={zero} style={btn(false, zero)} onClick={() => setConfig('zero')}>Listed, max_fails=0</button>
<button type='button' disabled={step === 0} style={{ ...btn(step === 0, false), marginLeft: 12 }} onClick={() => setStep(step - 1)}>Back</button>
<button type='button' disabled={step === 2} style={btn(step === 2, false)} onClick={() => setStep(step + 1)}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{on && step === 0 && <span data-claude-text-id='say-on-1'>Moving a refused list on counts as a failure of the copy that refused it, and one failure takes a copy out for 10 seconds. The first list took out two copies, and the second took out the last.</span>}
{on && step === 1 && <span data-claude-text-id='say-on-2'>The app never saw this save. nginx had taken every copy out of rotation, so it answered by itself.</span>}
{on && step === 2 && <span data-claude-text-id='say-on-3'>nginx tries the copies again. In a spike the next lists come at once, and it starts over.</span>}
{config === 'off' && step === 0 && <span data-claude-text-id='say-off-1'>A 503 that isn't in proxy_next_upstream is just an answer: nginx passes it on, with its Retry-After.</span>}
{config === 'off' && step > 0 && <span data-claude-text-id='say-off-2'>No refusal counted against a copy, so nginx could use all three the whole time.</span>}
{zero && step === 0 && <span data-claude-text-id='say-zero-1'>nginx still tries a refused list on the next copy, but max_fails=0 stops it counting failures. Every copy pays for every list.</span>}
{zero && step > 0 && <span data-claude-text-id='say-zero-2'>nginx counts no failures, so it could use all three copies the whole time.</span>}
</div>
</div>
</div>;
};
