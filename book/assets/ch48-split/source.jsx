const holds = (way, gpu, layer) => way === 'copies' ? { from: 0, part: 1 } : way === 'split' ? { from: gpu / 4, part: 0.25 } : gpu === layer ? { from: 0, part: 1 } : { from: 0, part: 0 };
const busy = (way, gpu) => way === 'copies' ? 'ABCD'.charAt(gpu) : way === 'split' ? 'A' : 'DCBA'.charAt(gpu);
export default () => {
const [way, setWay] = useState('split');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const all = [0, 1, 2, 3], W = 139, X = i => 84 + i * 171, c = i => X(i) + W / 2, L = r => 152 + r * 30;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const box = i => <g><rect x={X(i)} y='116' width={W} height='194' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>{all.map(r => { const h = holds(way, i, r); return <g key={r}><rect x={X(i) + 12} y={L(r)} width={W - 24} height='22' rx='4' fill='none' stroke={edge} strokeWidth='1' strokeDasharray={h.part === 1 ? 'none' : '3 4'}/>{h.part > 0 && <rect x={X(i) + 12 + h.from * (W - 24)} y={L(r)} width={h.part * (W - 24)} height='22' rx='4' fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>}</g>; })}<rect x={X(i) + 12} y='274' width={W - 24} height='26' rx='6' fill={tint}/><text x={c(i)} y='291' textAnchor='middle' fontWeight='600' fill={ink}>{`batch ${busy(way, i)}`}</text></g>;
return <div>
<svg viewBox='0 0 760 364' role='img' aria-label='Copy a model that fits on one GPU; split one that is too big' fontSize='13'>
<defs><marker id='split-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Copy a model that fits on one GPU; split one that is too big</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One small model, of four layers, on four GPUs. Blue is the part of the weights that a GPU holds.</text>
<g data-claude-anchor='arrivals'>
{way === 'copies' && all.map(i => <g key={i}><text x={c(i)} y='82' textAnchor='middle' fill={ink}>{`batch ${busy(way, i)}`}</text><path d={`M${c(i)} 90V114`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#split-arrow)'/></g>)}
{way === 'split' && <g><text data-claude-text-id='in-split' x='410' y='82' textAnchor='middle' fill={ink}>batch A, to all four at once</text><path d={`M410 89V98M${c(0)} 98H${c(3)}`} fill='none' stroke={quiet} strokeWidth='1.5'/>{all.map(i => <path key={i} d={`M${c(i)} 98V114`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#split-arrow)'/>)}</g>}
{way === 'layers' && <g><text data-claude-text-id='in-layers' x={c(0)} y='82' textAnchor='middle' fill={ink}>next: batch A again, for another token</text><path d={`M${c(0)} 90V114`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#split-arrow)'/></g>}</g>
<g data-claude-anchor='gpu-1'>{box(0)}<text data-claude-text-id='g1' x={c(0)} y='139' textAnchor='middle' fontWeight='600' fill={ink}>GPU 1</text></g><g data-claude-anchor='gpu-2'>{box(1)}<text data-claude-text-id='g2' x={c(1)} y='139' textAnchor='middle' fontWeight='600' fill={ink}>GPU 2</text></g><g data-claude-anchor='gpu-3'>{box(2)}<text data-claude-text-id='g3' x={c(2)} y='139' textAnchor='middle' fontWeight='600' fill={ink}>GPU 3</text></g><g data-claude-anchor='gpu-4'>{box(3)}<text data-claude-text-id='g4' x={c(3)} y='139' textAnchor='middle' fontWeight='600' fill={ink}>GPU 4</text></g>
<g data-claude-anchor='rows' fontSize='12'><text data-claude-text-id='l1' x='24' y='167' fill={quiet}>layer 1</text><text data-claude-text-id='l2' x='24' y='197' fill={quiet}>layer 2</text><text data-claude-text-id='l3' x='24' y='227' fill={quiet}>layer 3</text><text data-claude-text-id='l4' x='24' y='257' fill={quiet}>layer 4</text><text data-claude-text-id='now' x='24' y='291' fill={quiet}>works on</text></g>
<g data-claude-anchor='between'>{way === 'split' && [0, 1, 2].map(i => all.map(r => <path key={`${i}${r}`} d={`M${X(i) + W + 3} ${L(r) + 11}H${X(i + 1) - 3}`} fill='none' stroke={quiet} strokeWidth='1.5' markerStart='url(#split-arrow)' markerEnd='url(#split-arrow)'/>))}{way === 'layers' && [0, 1, 2].map(i => <path key={i} d={`M${X(i) + W - 11} ${L(i) + 11}H${X(i) + W + 16}V${L(i + 1) + 11}H${X(i + 1) + 10}`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#split-arrow)'/>)}
{way === 'copies' && <text data-claude-text-id='cross-copies' x='84' y='344' fill={ink}>Nothing crosses between the GPUs. Each works alone, on a batch of its own.</text>}{way === 'split' && <text data-claude-text-id='cross-split' x='84' y='344' fill={ink}>Results cross inside every layer, both ways. All four GPUs work on the same pass.</text>}{way === 'layers' && <text data-claude-text-id='cross-layers' x='84' y='344' fill={ink}>Each GPU hands its result to the next. Four batches are inside, each at its own layer.</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{way === 'copies' ? 'Four times the people, if the model fits on one GPU' : way === 'split' ? 'Room for a bigger model, and one answer can be faster' : 'Room for a bigger model, but one answer gets no faster'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={way === 'copies'} style={btn(way === 'copies')} onClick={() => setWay('copies')}>Four copies</button>
<button type='button' aria-pressed={way === 'split'} style={btn(way === 'split')} onClick={() => setWay('split')}>Split every layer</button>
<button type='button' aria-pressed={way === 'layers'} style={btn(way === 'layers')} onClick={() => setWay('layers')}>Divide the layers</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{way === 'copies' && <span data-claude-text-id='say-copies'>The weights are stored four times, once for each copy, and each copy has a cache of its own.</span>}
{way === 'split' && <span data-claude-text-id='say-split'>A pass can be faster, because each GPU fetches only a quarter of the weights. But they wait for each other's results many times a pass, so they need very fast links.</span>}
{way === 'layers' && <span data-claude-text-id='say-layers'>Every token still visits every layer in turn. All four GPUs are busy here because there are four batches; with fewer, some would sit idle.</span>}
</div>
</div>
</div>;
};
