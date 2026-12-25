const PEOPLE = [{ who: 'Ana', percent: 70 }, { who: 'Ben', percent: 20 }, { who: 'Cal', percent: 10 }];
const split = total => {
const rows = PEOPLE.map(p => ({ ...p, down: Math.floor(total * p.percent / 100), lost: total * p.percent % 100, extra: 0 }));
const left = total - rows.reduce((sum, r) => sum + r.down, 0);
const lucky = [...rows].sort((a, b) => b.lost - a.lost).slice(0, left).map(r => r.who);
return rows.map(r => ({ ...r, extra: lucky.includes(r.who) ? 1 : 0 })); };
const tie = rows => { const paid = rows.filter(r => r.extra === 1), least = Math.min(...paid.map(r => r.lost)); const loser = rows.find(r => r.extra === 0 && r.lost === least); return loser ? { winner: paid.find(r => r.lost === least).who, loser: loser.who } : null; };
const tenths = n => `${Math.floor(n / 100)}.${n % 100 / 10}`;
export default () => {
const [total, setTotal] = useState(999);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const rows = split(total), down = rows.reduce((sum, r) => sum + r.down, 0), left = total - down, even = tie(rows), paid = rows.filter(r => r.extra === 1).map(r => r.who);
const row = (r, i) => { const y = 104 + i * 50; return <g key={r.who} data-claude-anchor={`share-${r.who}`}><text x='24' y={y + 21} fontWeight='600' fill={ink}>{r.who}</text><text x='62' y={y + 21} fill={ink}>{`${r.percent}%`}</text><text x='206' y={y + 21} textAnchor='end' fill={ink}>{tenths(total * r.percent)}</text><text x='324' y={y + 21} textAnchor='end' fill={ink}>{r.down}</text><rect x='372' y={y + 6} width='180' height='22' rx='4' fill='none' stroke={edge} strokeWidth='1.25'/>{r.lost > 0 && <rect x='372' y={y + 6} width={r.lost * 1.8} height='22' rx='4' fill={r.extra === 1 ? accent : tint} fillOpacity={r.extra === 1 ? 0.16 : 1} stroke={r.extra === 1 ? accent : quiet} strokeWidth={r.extra === 1 ? 2 : 1.25}/>}<text x='564' y={y + 21} fill={ink}>{tenths(r.lost)}</text>{r.extra === 1 && <text x='636' y={y + 21} textAnchor='middle' fontWeight='600' fill={accent}>+1</text>}<text x='736' y={y + 21} textAnchor='end' fontWeight='600' fill={ink}>{r.down + r.extra}</text></g>; };
return <div>
<svg viewBox='0 0 760 272' role='img' aria-label='The cents left over go to the shares that lost the most' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The cents left over go to the shares that lost the most</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each share is rounded down first. The bar is the part of a cent it lost, and blue gets one back.</text>
<g data-claude-anchor='headings' fontSize='12'><text data-claude-text-id='h-exact' x='206' y='88' textAnchor='end' fill={quiet}>exact share, in cents</text><text data-claude-text-id='h-down' x='324' y='88' textAnchor='end' fill={quiet}>rounded down</text><text data-claude-text-id='h-lost' x='372' y='88' fill={quiet}>lost: a full bar is one cent</text><text data-claude-text-id='h-gets' x='736' y='88' textAnchor='end' fill={quiet}>gets</text></g>
<g data-claude-anchor='shares'>{rows.map(row)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${rows.map(r => r.down + r.extra).join(' + ')} = ${total}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`The total: ${total} cents`}<input type='range' min='990' max='1000' step='1' value={total} onChange={e => setTotal(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{left === 0 && <span data-claude-text-id='say-none'>Every share is a whole number of cents, so nothing is lost and nothing is left over.</span>}
{left > 0 && <span>{`Rounded down, the shares make ${down}, which leaves ${left} ${left === 1 ? 'cent' : 'cents'}: ${left === 1 ? `it goes to ${paid.at(0)}` : `one each to ${paid.join(' and ')}`}.${even ? ` ${even.winner} and ${even.loser} lost the same, and ${even.winner} is listed first.` : ''}`}</span>}
</div>
</div>
</div>;
};
