const RANGES = [{ name: '127/8', base: [127, 0, 0, 0], bits: 8 }, { name: '10/8', base: [10, 0, 0, 0], bits: 8 }, { name: '172.16/12', base: [172, 16, 0, 0], bits: 12 }, { name: '192.168/16', base: [192, 168, 0, 0], bits: 16 }, { name: '169.254/16', base: [169, 254, 0, 0], bits: 16 }, { name: '100.64/10', base: [100, 64, 0, 0], bits: 10 }, { name: '224/4', base: [224, 0, 0, 0], bits: 4 }, { name: '240/4', base: [240, 0, 0, 0], bits: 4 }];
const bitsOf = r => r.base.flatMap(b => Array.from({ length: 8 }, (_, i) => Math.floor(b / 2 ** (7 - i)) % 2));
const lowHigh = r => { const bits = bitsOf(r), byte = f => Array.from({ length: 4 }, (_, k) => bits.slice(k * 8, k * 8 + 8).reduce((n, b, i) => n * 2 + (k * 8 + i < r.bits ? b : f), 0)); return { low: byte(0), high: byte(1) }; };
export default () => {
const [name, setName] = useState('172.16/12');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const r = RANGES.find(x => x.name === name), bits = bitsOf(r), { low, high } = lowHigh(r);
const X = i => 24 + i * 21.5 + Math.floor(i / 8) * 9;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const brace = (from, to, on) => <path d={`M${X(from) + 1} 146v6H${X(to) + 18}v-6`} fill='none' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/>;
return <div>
<svg viewBox='0 0 760 186' role='img' aria-label='The number after the slash says how many bits are fixed' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The number after the slash says how many bits are fixed</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The 32 bits of an IPv4 address, 8 to a number. A blue bit is fixed, and an empty one can be 0 or 1.</text>
<g data-claude-anchor='bytes'>{low.map((v, k) => <text key={k} x={(X(k * 8) + X(k * 8 + 7) + 19) / 2} y='92' textAnchor='middle' fontWeight='600' fill={ink}>{v === high.at(k) ? v : `${v} to ${high.at(k)}`}</text>)}</g>
<g data-claude-anchor='bits'>{bits.map((b, i) => <g key={i}><rect x={X(i)} y='104' width='19' height='34' rx='4' fill={i < r.bits ? accent : 'none'} fillOpacity='0.16' stroke={i < r.bits ? accent : edge} strokeWidth={i < r.bits ? 1.75 : 1.25}/>{i < r.bits && <text x={X(i) + 9.5} y='126' textAnchor='middle' fill={ink}>{b}</text>}</g>)}</g>
<g data-claude-anchor='braces'>{brace(0, r.bits - 1, true)}{brace(r.bits, 31, false)}<text x={X(0) + 1} y='170' fontSize='12' fill={ink}>{`${r.bits} fixed`}</text><text x={X(31) + 18} y='170' textAnchor='end' fontSize='12' fill={ink}>{`${32 - r.bits} free`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${low.join('.')} to ${high.join('.')}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>{RANGES.map(x => <button key={x.name} type='button' aria-pressed={x.name === name} style={btn(x.name === name)} onClick={() => setName(x.name)}>{x.name}</button>)}</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{r.bits % 8 === 0 && <span data-claude-text-id='say-even'>The fixed bits end where a number ends, so each number is either fixed or can be anything from 0 to 255.</span>}
{r.bits % 8 !== 0 && <span data-claude-text-id='say-cut'>The fixed bits end in the middle of a number, so that number covers a stretch of values.</span>}
</div>
</div>
</div>;
};
