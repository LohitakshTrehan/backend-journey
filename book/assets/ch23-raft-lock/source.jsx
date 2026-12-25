const LAST = 7, FIRST = 6;
const run = step => {
const e7 = { i: 7, term: 2, does: 'acquire job, a' }, lost = { i: 8, term: 2, does: 'acquire job, c' }, noop = { i: 8, term: 3, does: 'no-op' }, e9 = { i: 9, term: 3, does: 'acquire job, b' };
const rest = [...(step >= 2 ? [e7] : []), ...(step >= 5 ? [noop] : []), ...(step >= 6 ? [e9] : [])];
return { n1: { term: step === LAST ? 3 : 2, role: step < 4 ? 'leader' : step < LAST ? 'old leader' : 'follower', log: step === LAST ? rest : [e7, ...(step >= 3 ? [lost] : [])] }, n2: { term: step < 4 ? 2 : 3, role: step < 4 ? 'follower' : 'leader', log: rest }, n3: { term: step < 4 ? 2 : 3, role: step === 4 ? 'voted for n2' : 'follower', log: rest } };
};
const stored = (nodes, e) => Object.values(nodes).filter(n => n.log.includes(e)).length;
const find = (nodes, name, i) => Object.entries(nodes).filter(([k]) => k === name).map(([, n]) => n.log.find(e => e.i === i)).at(0);
const state = (nodes, name, i) => { const n = stored(nodes, find(nodes, name, i)); return `is stored by ${n} of 3: ${n >= 2 ? 'committed' : 'not committed'}`; };
const result = step => { const nodes = run(step); return step === 1 ? `Entry 7 ${state(nodes, 'n1', 7)} yet` : step === 2 ? `Entry 7 ${state(nodes, 'n1', 7)}` : step === 3 ? `n1's entry 8 ${state(nodes, 'n1', 8)}` : step === 4 ? 'n2 has 2 of 3 votes, so it leads term 3' : step === 5 ? `n2's entry 8 ${state(nodes, 'n2', 8)}` : step === 6 ? `Committed: 7, 8 and 9. n1's entry 8 never counts` : 'All three logs agree on 7, 8 and 9'; };
export default () => {
const [step, setStep] = useState(FIRST);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const nodes = run(step), H = 40, C6 = 112, BW = 168, col = i => 200 + (i - 7) * 184, Y = name => name === 'n1' ? 104 : name === 'n2' ? 198 : 256;
const blue = (x, y, w) => <rect x={x} y={y} width={w} height={H} rx='8' fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='1.5'/>;
const entry = (e, y) => <g key={e.i}>{stored(nodes, e) >= 2 ? blue(col(e.i), y, BW) : <rect x={col(e.i)} y={y} width={BW} height={H} rx='8' fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='5 4'/>}<text x={col(e.i) + BW / 2} y={y + 24} textAnchor='middle' fill={ink}>{`term ${e.term}: ${e.does}`}</text></g>;
const node = ([name, n]) => <g key={name}><text x='24' y={Y(name) + 18} fontWeight='600' fill={ink}>{`${name}, term ${n.term}`}</text><text x='24' y={Y(name) + 35} fontSize='12' fill={ink}>{n.role}</text>{blue(C6, Y(name), 72)}<text x={C6 + 36} y={Y(name) + 24} textAnchor='middle' fill={ink}>earlier</text>{n.log.map(e => entry(e, Y(name)))}</g>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='Only an entry a majority stores becomes a grant' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Only an entry a majority stores becomes a grant</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Three nodes' logs. Blue entries are committed. A dashed one is stored by n1 alone.</text>
<g data-claude-anchor='columns'><text data-claude-text-id='col-6' x='148' y='88' textAnchor='middle' fontSize='12' fill={quiet}>entries 1 to 6</text><text data-claude-text-id='col-7' x='284' y='88' textAnchor='middle' fontSize='12' fill={quiet}>entry 7</text><text data-claude-text-id='col-8' x='468' y='88' textAnchor='middle' fontSize='12' fill={quiet}>entry 8</text><text data-claude-text-id='col-9' x='652' y='88' textAnchor='middle' fontSize='12' fill={quiet}>entry 9</text></g>
<g data-claude-anchor='nodes'>{Object.entries(nodes).map(node)}</g>
{step >= 4 && step < LAST && <text data-claude-text-id='n1-8-state' x='468' y='161' textAnchor='middle' fontSize='12' fill={ink}>never commits</text>}
{step >= 3 && step < LAST && <g data-claude-anchor='cut'><path d='M24 176H650' fill='none' stroke={line} strokeWidth='1.5' strokeDasharray='2 5'/><text data-claude-text-id='cut' x='736' y='180' textAnchor='end' fill={ink}>network cut</text></g>}
<g data-claude-anchor='tokens' fontSize='12'>{step >= 2 && <text data-claude-text-id='token-7' x='284' y='314' textAnchor='middle' fill={ink}>a's token is 7</text>}{step >= 5 && <text data-claude-text-id='noop-8' x='468' y='314' textAnchor='middle' fill={ink}>n2's first entry as leader</text>}{step >= 6 && <text data-claude-text-id='token-9' x='652' y='314' textAnchor='middle' fill={ink}>b's token is 9</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(step)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={step === 1} style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} onClick={() => setStep(n => Math.max(1, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={{ ...btn, opacity: step === LAST ? 0.45 : 1 }} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next</button>
<span>{`Step ${step} of ${LAST}`}</span>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>Client a asks for the lock. n1 leads term 2, so it appends the request to its own log and sends it to the others.</span>}
{step === 2 && <span data-claude-text-id='say-2'>n2 and n3 have stored it too, though one of them would have been enough. Client a holds the lock.</span>}
{step === 3 && <span data-claude-text-id='say-3'>The network cuts n1 off, and a's lease runs out. n1 can still append client c's request, but n2 and n3 never receive it.</span>}
{step === 4 && <span data-claude-text-id='say-4'>n2 heard no heartbeat, so it started term 3 and asked for votes. Its own and n3's make a majority.</span>}
{step === 5 && <span data-claude-text-id='say-5'>A new leader starts its term with an empty entry, a no-op. n2 and n3 store it, and two of three is a majority.</span>}
{step === 6 && <span data-claude-text-id='say-6'>With a's lease over, b gets the lock. A store that has seen token 9 refuses a's late write with token 7.</span>}
{step === 7 && <span data-claude-text-id='say-7'>The cut heals. n1 hears of term 3 and becomes a follower, and n2's log replaces its entry 8. Client c never got the lock.</span>}
</div>
</div>
</div>;
};
