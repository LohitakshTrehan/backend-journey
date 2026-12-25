const VALUES = Array.from({ length: 20 }, (_, h) => h);
const dealt = VALUES.map(slot => slot % 4);
const grown = [1, 2, 3, 4].reduce(own => { const held = k => own.filter(o => o === k).length, from = [0, 1, 2, 3].reduce((a, b) => held(b) > held(a) ? b : a), slot = own.indexOf(from); return own.map((o, s) => s === slot ? 4 : o); }, dealt);
const ownerOf = (scheme, nodes, h) => scheme === 'mod' ? h % nodes : nodes === 5 ? grown.at(h) : dealt.at(h);
const movedOf = scheme => VALUES.filter(h => ownerOf(scheme, 4, h) !== ownerOf(scheme, 5, h));
export default () => {
const [scheme, setScheme] = useState('mod');
const [nodes, setNodes] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const moved = nodes === 5 ? movedOf(scheme) : [], mod = scheme === 'mod';
const box = h => { const x = 24 + (h % 10) * 71.6, y = h < 10 ? 76 : 164, hot = moved.includes(h); return <g key={h}><rect x={x} y={y} width='64' height='50' rx='8' fill={hot ? accent : 'none'} fillOpacity='0.12' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/><text x={x + 32} y={y + 21} textAnchor='middle' fill={ink}>{h}</text><text x={x + 32} y={y + 40} textAnchor='middle' fontWeight='600' fill={ink}>{`n${ownerOf(scheme, nodes, h)}`}</text>{hot && <text x={x + 32} y={y + 67} textAnchor='middle' fontSize='12' fill={quiet}>{`was n${ownerOf(scheme, 4, h)}`}</text>}</g>; };
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 252' role='img' aria-label='A fifth node: hash mod N moves 16 of 20 keys, fixed slots move 4' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A fifth node: hash mod N moves 16 of 20 keys, fixed slots move 4</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Twenty keys, whose hashes are 0 to 19. Under each hash is the node that holds it. Blue: it just moved.</text>
<g data-claude-anchor='keys'>{VALUES.map(box)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{nodes === 5 ? `${moved.length} of 20 keys changed node: ${moved.length * 5}%` : `4 nodes, with ${VALUES.filter(h => ownerOf(scheme, 4, h) === 0).length} keys each`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={mod} style={btn(mod)} onClick={() => setScheme('mod')}>hash mod N</button>
<button type='button' aria-pressed={!mod} style={{ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: !mod ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: !mod ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', marginRight: 16 }} onClick={() => setScheme('slots')}>20 fixed slots</button>
<button type='button' aria-pressed={nodes === 4} style={btn(nodes === 4)} onClick={() => setNodes(4)}>4 nodes</button>
<button type='button' aria-pressed={nodes === 5} style={btn(nodes === 5)} onClick={() => setNodes(5)}>5 nodes</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{mod && nodes === 4 && <span data-claude-text-id='say-mod-4'>The hash picks the node directly. Take hash 7: 7 mod 4 is 3, so it lives on n3.</span>}
{mod && nodes === 5 && <span data-claude-text-id='say-mod-5'>Take hash 7: 7 mod 4 is 3, but 7 mod 5 is 2, so it moves from n3 to n2. Only 0 to 3 give the same answer both times.</span>}
{!mod && nodes === 4 && <span data-claude-text-id='say-slots-4'>The hash picks a slot, and a table says which node holds it. Hash 7 is in slot 7, which was dealt to n3.</span>}
{!mod && nodes === 5 && <span data-claude-text-id='say-slots-5'>Hash 7 is still in slot 7, and slot 7 is still on n3. n4 took one whole slot from each node, and nothing else moved.</span>}
</div>
</div>
</div>;
};
