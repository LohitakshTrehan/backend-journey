export default () => {
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const mark = (x, y, w, on) => <rect x={x - 6} y={y - 15} width={w + 12} height='22' rx='5' fill={on ? accent : 'none'} fillOpacity='0.16' stroke={on ? accent : 'none'} strokeWidth='2'/>;
const card = (y, h) => <rect x='24' y={y} width='712' height={h} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>;
const found = step === 5, W = 226, px = i => 24 + i * 243;
const proc = (i, one) => <rect x={px(i)} y='212' width={W} height='72' rx='8' fill={found ? accent : tint} fillOpacity={found ? 0.1 : 1} stroke={found ? accent : edge} strokeWidth={found ? 2 : 1.25}/>;
const up = (i, on) => <path d={`M${px(i) + W / 2} 212V158`} fill='none' stroke={on ? accent : line} strokeWidth={on ? 2.5 : 1.5} strokeDasharray={i === 1 ? 'none' : '4 4'} markerEnd={on ? 'url(#plan-arrow-on)' : 'url(#plan-arrow)'}/>;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 424' role='img' aria-label='The row was found, and the plan still prints rows=0' fontSize='13'>
<defs><marker id='plan-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='plan-arrow-on' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The row was found, and the plan still prints rows=0</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The plan above, its two steps drawn as boxes. Rows flow up, so read it from the bottom.</text>
<g data-claude-anchor='gather'>{card(68, 88)}{mark(361, 144, 43, step === 6)}{mark(424, 144, 50, step === 6)}
<text data-claude-text-id='gather' x='40' y='92' fontWeight='600' fill={ink}>Gather</text>
<text data-claude-text-id='g-guess' x='40' y='122' fontSize='12' fill={quiet}>the guess</text><text data-claude-text-id='g-cost' x='152' y='122' fontSize='12' style={mono} fill={ink}>cost=1000.00..10041.77</text><text data-claude-text-id='g-rows' x='331' y='122' fontSize='12' style={mono} fill={ink}>rows=1</text><text data-claude-text-id='g-width' x='394' y='122' fontSize='12' style={mono} fill={ink}>width=287</text>
<text data-claude-text-id='g-real' x='40' y='144' fontSize='12' fill={quiet}>what happened</text><text data-claude-text-id='g-time' x='152' y='144' fontSize='12' style={mono} fill={ink}>actual time=14.952..18.590</text><text data-claude-text-id='g-got' x='361' y='144' fontSize='12' style={mono} fill={ink}>rows=1</text><text data-claude-text-id='g-loops' x='424' y='144' fontSize='12' style={mono} fill={ink}>loops=1</text></g>
<g data-claude-anchor='rows-up'>{up(0, false)}{up(1, step >= 5)}{up(2, false)}</g>
<text data-claude-text-id='row-up' x='392' y='190' fontSize='12' fill={quiet}>the row</text>
<text data-claude-text-id='none-up-1' x='149' y='190' fontSize='12' fill={quiet}>nothing</text>
<text data-claude-text-id='none-up-2' x='635' y='190' fontSize='12' fill={quiet}>nothing</text>
<g data-claude-anchor='processes'>{proc(0)}{proc(1)}{proc(2)}
<text data-claude-text-id='p1' x='40' y='236' fontWeight='600' fill={ink}>A process</text><text data-claude-text-id='p1-read' x='40' y='254' fontSize='12' fill={quiet}>reads its share of the rows</text><text data-claude-text-id='p1-found' x='40' y='272' fill={ink}>finds 0</text>
<text data-claude-text-id='p2' x='283' y='236' fontWeight='600' fill={ink}>A process</text><text data-claude-text-id='p2-read' x='283' y='254' fontSize='12' fill={quiet}>reads its share of the rows</text><text data-claude-text-id='p2-found' x='283' y='272' fontWeight='600' fill={ink}>finds 1</text>
<text data-claude-text-id='p3' x='526' y='236' fontWeight='600' fill={ink}>A process</text><text data-claude-text-id='p3-read' x='526' y='254' fontSize='12' fill={quiet}>reads its share of the rows</text><text data-claude-text-id='p3-found' x='526' y='272' fill={ink}>finds 0</text></g>
<g data-claude-anchor='scan'>{card(300, 112)}{mark(152, 354, 280, step === 2)}{mark(152, 376, 188, step === 3)}{mark(361, 376, 43, step === 5)}{mark(424, 376, 50, step === 1)}{mark(152, 400, 224, step === 4)}
<text data-claude-text-id='scan' x='40' y='324' fontWeight='600' fill={ink}>Parallel Seq Scan on notes</text>
<text data-claude-text-id='s-guess' x='40' y='354' fontSize='12' fill={quiet}>the guess</text><text data-claude-text-id='s-cost' x='152' y='354' fontSize='12' style={mono} fill={ink}>cost=0.00..9041.67</text><text data-claude-text-id='s-rows' x='302' y='354' fontSize='12' style={mono} fill={ink}>rows=1</text><text data-claude-text-id='s-width' x='365' y='354' fontSize='12' style={mono} fill={ink}>width=287</text>
<text data-claude-text-id='s-real' x='40' y='376' fontSize='12' fill={quiet}>what happened</text><text data-claude-text-id='s-time' x='152' y='376' fontSize='12' style={mono} fill={ink}>actual time=10.345..11.785</text><text data-claude-text-id='s-got' x='361' y='376' fontSize='12' style={mono} fill={ink}>rows=0</text><text data-claude-text-id='s-loops' x='424' y='376' fontSize='12' style={mono} fill={ink}>loops=3</text>
<text data-claude-text-id='s-removed' x='152' y='400' fontSize='12' style={mono} fill={ink}>Rows Removed by Filter: 66666</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} disabled={step === 1} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === 6 ? 0.45 : 1 }} disabled={step === 6} onClick={() => setStep(s => Math.min(6, s + 1))}>Next</button>
<span>{`Field ${step} of 6`}</span></div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 1 && <span data-claude-anchor='say-1'><b data-claude-text-id='b-1'>loops=3.</b> <span data-claude-text-id='t-1'>Three processes ran this step at the same time: the one serving your connection, and the 2 workers it launched. Each read its own share of the table. The shares are rarely equal.</span></span>}
{step === 2 && <span data-claude-anchor='say-2'><b data-claude-text-id='b-2'>The first brackets</b> <span data-claude-text-id='t-2'>are the planner's guess, made before the query ran. Cost is in units of its own, not milliseconds. It expected 1 row, 287 bytes wide.</span></span>}
{step === 3 && <span data-claude-anchor='say-3'><b data-claude-text-id='b-3'>The second brackets</b> <span data-claude-text-id='t-3'>are what happened, in milliseconds: until the first row, then until the last. With 3 loops, these are averages for one process.</span></span>}
{step === 4 && <span data-claude-anchor='say-4'><b data-claude-text-id='b-4'>Rows Removed by Filter.</b> <span data-claude-text-id='t-4'>199,999 of the 200,000 rows didn't match. Averaged over 3 processes, that's 66,666 each.</span></span>}
{step === 5 && <span data-claude-anchor='say-5'><b data-claude-text-id='b-5'>rows=0.</b> <span data-claude-text-id='t-5'>The three processes found 0, 1 and 0 rows. That's 0.33 on average, and Postgres 16 prints whole numbers. The row was found.</span></span>}
{step === 6 && <span data-claude-anchor='say-6'><b data-claude-text-id='b-6'>Gather</b> <span data-claude-text-id='t-6'>collects from all three. It ran once and has the row, so here the plan says rows=1.</span></span>}
</div>
</div>
</div>;
};
