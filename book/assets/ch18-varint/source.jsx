const NUMBERS = [1, 2, 5, 20, 64, 100, 127, 128, 129, 150, 300, 500, 1000, 5000, 16383, 16384, 16385, 100000, 1000000, 2097151, 2097152, 50000000, 268435455, 268435456, 1800000000];
const sevens = n => n < 128 ? [n] : [n % 128, ...sevens(Math.floor(n / 128))];
const varint = n => sevens(n).map((g, i, all) => i < all.length - 1 ? g + 128 : g);
const hex = b => b.toString(16).padStart(2, '0');
const comma = n => n.toLocaleString('en-US');
export default () => {
const [at, setAt] = useState(NUMBERS.indexOf(300));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', whiteSpace: 'pre' };
const n = NUMBERS.at(at), low = sevens(n), high = [...low].reverse(), bytes = varint(n), size = low.length, last = at === NUMBERS.length - 1;
const X = i => 24 + i * 146, mid = i => X(i) + 79;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 346' role='img' aria-label='A varint spends one bit of each byte on more to come' fontSize='13'>
<defs><marker id='varint-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A varint spends one bit of each byte on 'more to come'</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The number in binary, cut into sevens from the right, then sent lowest group first. Blue is the extra bit.</text>
<text x='54' y='84' fontWeight='600' fill={ink}>{`${comma(n)} in binary`}</text>
<g data-claude-anchor='groups'>{high.map((g, p) => { const real = g.toString(2), pad = p === 0 ? '0'.repeat(7 - real.length) : ''; return <g key={p}><rect x={X(p) + 30} y='96' width='98' height='38' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x={mid(p)} y='120' textAnchor='middle' fontSize='15' style={mono} fill={ink}><tspan fill={quiet} fillOpacity='0.55'>{pad}</tspan>{p === 0 ? real : real.padStart(7, '0')}</text></g>; })}</g>
<g data-claude-anchor='order'>{high.map((g, p) => <path key={p} d={`M${mid(p)} 136L${mid(size - 1 - p)} 226`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#varint-arrow)'/>)}</g>
<g data-claude-anchor='bytes'>{bytes.map((b, i) => <g key={i}><rect x={X(i)} y='230' width='128' height='38' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><rect x={X(i)} y='230' width='28' height='38' rx='8' fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='2'/><text x={X(i) + 14} y='254' textAnchor='middle' fontSize='15' fontWeight='600' style={mono} fill={ink}>{b > 127 ? '1' : '0'}</text><text x={mid(i)} y='254' textAnchor='middle' fontSize='15' style={mono} fill={ink}>{(b % 128).toString(2).padStart(7, '0')}</text><text x={X(i)} y='288' fontSize='12' fill={ink}>{b > 127 ? '1 = more to come' : '0 = the last byte'}</text><text x={X(i)} y='312' fill={quiet}>{`byte ${i + 1}: `}<tspan fontSize='15' fontWeight='600' style={mono} fill={ink}>{hex(b)}</tspan></text></g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${comma(n)} is sent as ${bytes.map(hex).join(' ')}: ${size} byte${size > 1 ? 's' : ''}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap' }}><span style={{ minWidth: 148 }}>{`Number: ${comma(n)}`}</span><input type='range' min='0' max={NUMBERS.length - 1} step='1' value={at} aria-valuetext={comma(n)} onChange={e => setAt(Number(e.target.value))} style={{ width: 220 }}/></label>
<button type='button' aria-pressed={last} style={btn(last)} onClick={() => setAt(NUMBERS.length - 1)}>The note's time</button>
</div>
<div style={{ minHeight: 42, marginTop: 12 }}><span data-claude-text-id='say'>One byte reaches 127, two reach 16,383, and three reach 2,097,151. </span>{high.at(0) < 64 && <span data-claude-text-id='say-pad'>Grey zeros fill the highest group up to seven. </span>}{last && <span data-claude-text-id='say-time'>These are the last five bytes of the note above.</span>}</div>
</div>
</div>;
};
