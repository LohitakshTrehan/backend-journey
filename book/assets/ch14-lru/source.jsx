const SLOTS = 12, NAMES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const start = () => ({ slots: ['A', 'B', 'C', 'D'], made: 4, last: 'start' });
const add = (slots, key) => slots.length < SLOTS ? { slots: [...slots, key], rebuilt: false } : { slots: [...slots.filter(k => k !== ''), key], rebuilt: true };
const live = s => s.slots.filter(k => k !== '');
const drop = (slots, key) => slots.map(k => k === key ? '' : k);
const getOldest = s => { const key = live(s).at(0), next = add(drop(s.slots, key), key); return { ...s, slots: next.slots, last: next.rebuilt ? 'rebuilt' : 'get' }; };
const setNew = s => { const key = NAMES.at(s.made % 26), next = add(drop(s.slots, live(s).at(0)), key); return { slots: next.slots, made: s.made + 1, last: next.rebuilt ? 'rebuilt' : 'set' }; };
const passed = s => s.slots.findIndex(k => k !== '');
const first = () => [1, 2, 3, 4, 5].reduce(s => getOldest(s), start());
export default () => {
const [s, setS] = useState(first);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const keys = live(s), holes = passed(s), LX = i => 152 + i * 124, SX = i => 24 + i * 59.8;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 330' role='img' aria-label='The list knows its oldest entry; the Map walks past holes to find it' fontSize='13'>
<defs><marker id='lru-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='lru-arrow-on' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The list knows its oldest entry; the Map walks past holes to find it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One cache of four entries, kept in two ways. Blue is the oldest entry, the next to go.</text>
<g data-claude-anchor='linked-list'><text data-claude-text-id='list' x='24' y='88' fontWeight='600' fill={ink}>A Map and a linked list</text><text data-claude-text-id='head' x='24' y='130' fill={ink}>head, oldest</text>
{keys.map((k, i) => <g key={k}><rect x={LX(i)} y='106' width='84' height='38' rx='8' fill={i === 0 ? accent : 'none'} fillOpacity='0.14' stroke={i === 0 ? accent : edge} strokeWidth={i === 0 ? 2 : 1.25}/><text x={LX(i) + 42} y='130' textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>{k}</text>{i < 3 && <g><path d={`M${LX(i) + 86} 119H${LX(i) + 122}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#lru-arrow)'/><path d={`M${LX(i) + 122} 131H${LX(i) + 86}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#lru-arrow)'/></g>}</g>)}
<text data-claude-text-id='tail' x='624' y='130' fill={ink}>tail, newest</text><path d='M124 126H150' fill='none' stroke={accent} strokeWidth='2.5' markerEnd='url(#lru-arrow-on)'/></g>
<g data-claude-anchor='map-alone'><text data-claude-text-id='map' x='24' y='190' fontWeight='600' fill={ink}>A Map alone</text><text data-claude-text-id='map-is' x='114' y='190' fill={quiet}>its slots, in the order they were filled</text>
{Array.from({ length: SLOTS }, (_, i) => { const k = s.slots.at(i), used = i < s.slots.length, hole = used && k === '', old = i === holes; return <g key={i}><rect x={SX(i)} y='204' width='54' height='38' rx='8' fill={hole ? tint : old ? accent : 'none'} fillOpacity={old ? 0.14 : 1} stroke={old ? accent : edge} strokeWidth={old ? 2 : 1.25} strokeDasharray={used ? 'none' : '3 4'}/><text x={SX(i) + 27} y='228' textAnchor='middle' fontSize={hole ? 12 : 15} fontWeight={hole ? 400 : 600} fill={hole ? quiet : ink}>{hole ? 'hole' : used ? k : ''}</text></g>; })}
<path d={`M24 268H${SX(holes) + 27}V246`} fill='none' stroke={accent} strokeWidth='2.5' markerEnd='url(#lru-arrow-on)'/><text x='24' y='292' fill={ink}>{holes === 0 ? 'the first slot is live' : `keys().next() walks past ${holes} ${holes === 1 ? 'hole' : 'holes'}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`To find the oldest: the list looks at 1 entry, the Map at ${holes + 1} ${holes === 0 ? 'slot' : 'slots'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}><button type='button' style={btn} onClick={() => setS(getOldest)}>Get the oldest entry</button><button type='button' style={btn} onClick={() => setS(setNew)}>Set a new key</button><button type='button' style={btn} onClick={() => setS(start())}>Start again</button></div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{s.last === 'start' && <span data-claude-text-id='say-start'>Four entries, and no holes yet. Get the oldest a few times.</span>}
{s.last === 'get' && <span data-claude-text-id='say-get'>The entry you get becomes the newest. The list relinks it at the tail. The Map deletes the key and adds it again at the end, and its old slot stays behind as a hole.</span>}
{s.last === 'set' && <span data-claude-text-id='say-set'>The cache is full, so the oldest entry goes, and the new one joins at the end. In the Map, that's one more hole at the front.</span>}
{s.last === 'rebuilt' && <span data-claude-text-id='say-rebuilt'>The table was full, so V8 rebuilt it without the holes. A cache of thousands of entries has a far bigger table, so many more holes pile up first.</span>}
</div>
</div>
</div>;
};
