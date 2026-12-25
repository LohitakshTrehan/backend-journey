const VERSIONS = [{ who: 'alice', on: true, by: 100, until: 0 }, { who: 'bob', on: true, by: 100, until: 0 }, { who: 'carol', on: false, by: 100, until: 102 }, { who: 'carol', on: true, by: 102, until: 0 }];
const visible = (v, snap) => v.by < snap && (v.until === 0 || v.until >= snap);
const snapshot = (level, query) => level === 'rc' && query === 2 ? 103 : 102;
const answer = (level, query) => VERSIONS.filter(v => visible(v, snapshot(level, query)) && v.on).map(v => v.who);
export default () => {
const [level, setLevel] = useState('rc');
const [step, setStep] = useState(3);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const counted = answer(level, 1).length, listed = answer(level, 2), rc = level === 'rc';
const cards = (x, query) => VERSIONS.filter(v => query > 0 || v.by >= 0).map((v, i) => ({ v, i })).filter(c => query !== 1 || c.v.by < 102).map(c => { const seen = query > 0 && visible(c.v, snapshot(level, query)), y = 118 + c.i * 42, note = query === 1 ? '' : c.v.until > 0 ? `replaced by ${c.v.until}` : c.v.by > 100 ? `made by ${c.v.by}` : ''; return <g key={c.i}><rect x={x} y={y} width='216' height='34' rx='8' fill={seen ? accent : 'none'} fillOpacity='0.14' stroke={seen ? accent : edge} strokeWidth={seen ? 2 : 1.25}/><text x={x + 12} y={y + 22} fontWeight={seen ? 600 : 400} fill={seen || query === 0 ? ink : quiet}>{`${c.v.who}: ${c.v.on ? 'on call' : 'off call'}`}</text><text x={x + 204} y={y + 22} textAnchor='end' fontSize='12' fill={quiet}>{note}</text></g>; });
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 332' role='img' aria-label='When the snapshot is taken decides whether a report agrees with itself' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>When the snapshot is taken decides whether a report agrees with itself</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>An update adds a version of the row. Blue versions are the ones the query above them sees.</text>
<g data-claude-anchor='count' opacity={step >= 1 ? 1 : 0.25}><text data-claude-text-id='h1' x='24' y='84' fontWeight='600' fill={ink}>1. The report counts</text><text data-claude-text-id='s1' x='24' y='103' fontSize='12' fill={ink}>takes a snapshot</text>{cards(24, 1)}<text x='24' y='312' fontWeight='600' fill={ink}>{`${counted} on call`}</text></g>
<g data-claude-anchor='update' opacity={step >= 2 ? 1 : 0.25}><text data-claude-text-id='h2' x='272' y='84' fontWeight='600' fill={ink}>2. Carol goes on call</text><text data-claude-text-id='s2' x='272' y='103' fontSize='12' fill={quiet}>transaction 102, which commits</text>{cards(272, 0)}</g>
<g data-claude-anchor='list' opacity={step >= 3 ? 1 : 0.25}><text data-claude-text-id='h3' x='520' y='84' fontWeight='600' fill={ink}>3. The report lists</text>{rc && <text data-claude-text-id='s3-rc' x='520' y='103' fontSize='12' fill={ink}>takes a new snapshot</text>}{!rc && <text data-claude-text-id='s3-rr' x='520' y='103' fontSize='12' fill={ink}>keeps the snapshot of step 1</text>}{cards(520, 2)}<text x='520' y='312' fontWeight='600' fill={ink}>{`${listed.length} names: ${listed.join(', ')}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === 3 ? `The report says ${counted} on call, then lists ${listed.length} names` : step === 0 ? 'At the start: 2 on call, and carol is off' : step === 1 ? `The report says ${counted} on call` : `The report said ${counted} on call. Now 3 are`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={rc} style={btn(rc)} onClick={() => setLevel('rc')}>Read Committed</button>
<button type='button' aria-pressed={!rc} style={btn(!rc)} onClick={() => setLevel('rr')}>Repeatable Read</button>
<button type='button' style={{ ...btn(false), marginLeft: 12, opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === 3 ? 0.45 : 1 }} disabled={step === 3} onClick={() => setStep(n => Math.min(3, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>One report runs two queries in one transaction, and another transaction commits between them.</span>}
{step === 1 && <span data-claude-text-id='say-1'>The query sees all three rows, and counts the two that are on call.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The change adds a new version of carol's row and marks the old one. It doesn't wait, because the report's reads lock no rows.</span>}
{step === 3 && rc && <span data-claude-text-id='say-rc'>The second query takes its own snapshot, after 102 committed, so it sees carol's new version. Both queries told the truth, at two different moments.</span>}
{step === 3 && !rc && <span data-claude-text-id='say-rr'>The second query reads as of step 1. In that snapshot 102 hasn't committed, so it sees carol's old version. Reading locked no rows, so 102 didn't wait.</span>}
</div>
</div>
</div>;
};
