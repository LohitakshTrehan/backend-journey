const FLOOR = 0.0001, HALF = 0.5;
const bin = share => { const a = Math.max(share, FLOOR); return { a, diff: a - HALF, log: Math.log(a / HALF), adds: (a - HALF) * Math.log(a / HALF) }; };
const drift = percent => { const one = bin(percent / 100), two = bin((100 - percent) / 100); return { one, two, psi: one.adds + two.adds }; };
const verdict = v => v < 0.1 ? 'stable' : v < 0.25 ? 'watch' : 'act';
const num = (v, d) => v === 0 ? '0' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
const term = v => num(v, v < 0.025 ? 4 : 3);
const total = v => num(v, v < 0.01 ? 4 : v < 0.1 || Math.abs(v - 0.25) < 0.005 ? 3 : 2);
const short = a => a === FLOOR ? '0.0001' : a.toFixed(2);
export default () => {
const [first, setFirst] = useState(70);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const d = drift(first), what = verdict(d.psi);
const V = v => 24 + Math.min(v, 1.02) * 680, end = V(d.psi), mid = V(d.one.adds), off = d.psi > 1;
const panel = (x, b, served) => <g><path d={`M${x} 214H${x + 136}`} stroke={edge} strokeWidth='1.25'/><rect x={x + 8} y={214 - 50} width='52' height='50' fill={tint} stroke={edge} strokeWidth='1.25'/><text x={x + 34} y='156' textAnchor='middle' fill={ink}>50%</text>{served > 0 && <rect x={x + 76} y={214 - served} width='52' height={served} fill={accent} fillOpacity='0.16' stroke={accent} strokeWidth='2'/>}<text x={x + 102} y={214 - served - 8} textAnchor='middle' fontWeight='600' fill={ink}>{`${served}%`}</text><text x={x + 152} y='150' fill={ink}>{`${short(b.a)} − 0.50 = ${num(b.diff, 2)}`}</text><text x={x + 152} y='172' fill={ink}>{`ln(${short(b.a)} ÷ 0.50) = ${num(b.log, 3)}`}</text><text x={x + 152} y='196' fontWeight='600' fill={ink}>{`multiplied: ${term(b.adds)}`}</text></g>;
return <div>
<svg viewBox='0 0 760 346' role='img' aria-label='A bin that grew and a bin that shrank both add to the PSI' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A bin that grew and a bin that shrank both add to the PSI</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two bins, each holding half of the training values. Grey: training. Blue: what the service saw.</text>
<g data-claude-anchor='first-bin'><text x='24' y='86' fontWeight='600' fill={ink}>{first === 50 ? 'First bin: no change' : 'First bin: it grew'}</text>{panel(24, d.one, first)}</g>
<g data-claude-anchor='second-bin'><text x='396' y='86' fontWeight='600' fill={ink}>{first === 50 ? 'Second bin: no change' : first === 100 ? 'Second bin: it emptied' : 'Second bin: it shrank'}</text>{panel(396, d.two, 100 - first)}</g>
<g data-claude-anchor='scale'><rect x='24' y='270' width='680' height='28' fill={tint}/>
{d.one.adds > 0 && <rect x='24' y='270' width={mid - 24} height='28' fill={accent} fillOpacity='0.32'/>}{d.two.adds > 0 && <rect x={mid} y='270' width={end - mid} height='28' fill={accent} fillOpacity='0.16'/>}{d.psi > 0 && <path d={off ? `M${end} 270H24V298H${end}M${mid} 270V298` : `M24 270H${end}V298H24zM${mid} 270V298`} fill='none' stroke={accent} strokeWidth='2'/>}{off && <path d={`M${end + 1} 264l-6 13l8 6l-6 21`} fill='none' stroke={accent} strokeWidth='2'/>}
{mid - 24 > 38 && <text x={(24 + mid) / 2} y='288' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>{num(d.one.adds, 3)}</text>}{end - mid > 40 && <text x={off ? mid + 30 : (mid + end) / 2} y='288' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>{num(d.two.adds, 3)}</text>}{off && <text x='692' y='288' textAnchor='end' fontSize='12' fill={ink}>{`runs on to ${d.psi.toFixed(2)}`}</text>}
<path d='M92 246V267M92 301V306M194 246V267M194 301V306' stroke={quiet} strokeWidth='1.5'/>
<text data-claude-text-id='stable' x='58' y='256' textAnchor='middle' fill={ink} fontWeight={what === 'stable' ? 600 : 400}>stable</text><text data-claude-text-id='watch' x='143' y='256' textAnchor='middle' fill={ink} fontWeight={what === 'watch' ? 600 : 400}>watch</text><text data-claude-text-id='act' x='204' y='256' fill={ink} fontWeight={what === 'act' ? 600 : 400}>act</text>
<g fontSize='12'><text data-claude-text-id='t0' x='24' y='318' fill={quiet}>0</text><text data-claude-text-id='t1' x='92' y='318' textAnchor='middle' fill={quiet}>0.1</text><text data-claude-text-id='t2' x='194' y='318' textAnchor='middle' fill={quiet}>0.25</text><text data-claude-text-id='t3' x='364' y='318' textAnchor='middle' fill={quiet}>0.5</text><text data-claude-text-id='t4' x='704' y='318' textAnchor='middle' fill={quiet}>1</text><text data-claude-text-id='t5' x='736' y='318' textAnchor='end' fill={quiet}>PSI</text></g></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`PSI: ${term(d.one.adds)} + ${term(d.two.adds)} = ${total(d.psi)}, ${what}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Served in the first bin: ${first}%`}<input type='range' min='50' max='100' step='1' value={first} onChange={e => setFirst(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{first === 50 && <span data-claude-text-id='say-same'>The served values are spread just as the training values were, so neither bin adds anything.</span>}
{first > 50 && first < 100 && <span data-claude-text-id='say-both'>For the bin that grew, the difference and the log are both positive. For the one that shrank, both are negative. So both products are positive, and neither can hide the other.</span>}
{first === 100 && <span data-claude-text-id='say-empty'>The empty bin's share counts as 0.0001, since the log of 0 would be infinite. It adds 4.258, about 12 times as much as the bin that took everything.</span>}
</div>
</div>
</div>;
};
