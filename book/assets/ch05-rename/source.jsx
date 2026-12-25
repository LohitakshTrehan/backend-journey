const VERSIONS = { v1: { n: 1, reads: 'old', old: true, fresh: false }, v2: { n: 2, reads: 'old', old: true, fresh: true }, v3: { n: 3, reads: 'new', old: true, fresh: true }, v4: { n: 4, reads: 'new', old: false, fresh: true } };
const running = step => step <= 1 ? [VERSIONS.v1, VERSIONS.v1] : step === 2 ? [VERSIONS.v1, VERSIONS.v2] : step === 3 ? [VERSIONS.v2, VERSIONS.v2] : step === 4 ? [VERSIONS.v2, VERSIONS.v3] : step === 5 ? [VERSIONS.v3, VERSIONS.v4] : [VERSIONS.v4, VERSIONS.v4];
const save = (title, v) => ({ title, old: v.old ? title : '', fresh: v.fresh ? title : '' });
const copy = rows => rows.map(r => ({ ...r, fresh: r.fresh === '' ? r.old : r.fresh }));
const table = (step, early) => { let rows = [save('Plan launch', VERSIONS.v1)]; if (step >= 2) { if (early) rows = copy(rows); rows = [...rows, save('Buy milk', VERSIONS.v1), save('Call Ada', VERSIONS.v2)]; } if (step >= 3 && !early) rows = copy(rows); if (step >= 5) rows = [...rows, save('Pay rent', VERSIONS.v3), save('Book flight', VERSIONS.v4)]; return rows; };
const shown = (row, step) => running(step).every(v => (v.reads === 'old' ? row.old : row.fresh) !== '');
export default () => {
const [step, setStep] = useState(2);
const [early, setEarly] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const rows = table(step, early), pair = running(step), a = pair.at(0), b = pair.at(1), overlap = a.n !== b.n, lost = rows.filter(r => !shown(r, step)).length;
const hasOld = step < 6, hasNew = step >= 1, tx = 356, ty = 92, rh = 34;
const writes = v => v.old && v.fresh ? 'both columns' : v.old ? 'the old column' : 'the new column';
const card = (y, v, hot) => <g><rect x='24' y={y} width='292' height='86' rx='8' fill={hot ? accent : 'none'} fillOpacity='0.12' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25}/><text x='40' y={y + 26} fontWeight='600' fill={ink}>{`An instance on version ${v.n}`}</text><text x='40' y={y + 48} fontSize='12' fill={ink}>{`reads the ${v.reads} column`}</text><text x='40' y={y + 68} fontSize='12' fill={ink}>{`writes ${writes(v)}`}</text></g>;
const cellText = (v, exists) => !exists ? '' : v === '' ? 'empty' : v;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 316' role='img' aria-label='Two versions overlap in a rollout, so each step must suit both' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two versions overlap in a rollout, so each step must suit both</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Renaming a column in six steps. Each should start only once the one before it is done everywhere.</text>
<g data-claude-anchor='instances'><text data-claude-text-id='running' x='24' y='82' fontWeight='600' fill={ink}>Running now</text>{card(92, a, false)}{card(190, b, overlap)}</g>
<g data-claude-anchor='table'><text data-claude-text-id='notes' x={tx} y='82' fontWeight='600' fill={ink}>The notes table</text>
<rect x={tx} y={ty} width='380' height={30 + rows.length * rh} rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><path d={`M${tx} ${ty + 30}h380`} fill='none' stroke={edge} strokeWidth='1.25'/>
{hasOld && <text data-claude-text-id='col-old' x={tx + 14} y={ty + 20} fontSize='12' fill={quiet}>old column</text>}
{!hasOld && <text data-claude-text-id='col-old-gone' x={tx + 14} y={ty + 20} fontSize='12' fill={quiet}>(dropped)</text>}
{hasNew && <text data-claude-text-id='col-new' x={tx + 128} y={ty + 20} fontSize='12' fill={quiet}>new column</text>}
<text data-claude-text-id='col-app' x={tx + 262} y={ty + 20} fontSize='12' fill={quiet}>the app shows</text>
{rows.map((r, i) => { const y = ty + 30 + i * rh, ok = shown(r, step); return <g key={r.title}>{!ok && <rect x={tx + 3} y={y + 3} width='374' height={rh - 6} rx='6' fill={bad} fillOpacity='0.12' stroke={bad} strokeWidth='2'/>}
<text x={tx + 14} y={y + 22} fill={r.old === '' ? quiet : ink}>{cellText(r.old, hasOld)}</text><text x={tx + 128} y={y + 22} fill={r.fresh === '' ? quiet : ink}>{cellText(r.fresh, hasNew)}</text><text x={tx + 262} y={y + 22} fontWeight={ok ? 400 : 600} fill={ink}>{ok ? r.title : 'no title'}</text></g>; })}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 0 && <span data-claude-text-id='is-0'>Before: one version, one column</span>}
{step === 1 && <span data-claude-text-id='is-1'>Step 1: add the new column</span>}
{step === 2 && <span data-claude-text-id='is-2'>Step 2: deploy code that writes to both columns</span>}
{step === 3 && <span data-claude-text-id='is-3'>Step 3: copy the old data into the new column</span>}
{step === 4 && <span data-claude-text-id='is-4'>Step 4: deploy code that reads the new column</span>}
{step === 5 && <span data-claude-text-id='is-5'>Step 5: deploy code that stops writing the old column</span>}
{step === 6 && <span data-claude-text-id='is-6'>Step 6: drop the old column</span>}
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: step === 0 ? 0.45 : 1 }} disabled={step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: step === 6 ? 0.45 : 1 }} disabled={step === 6} onClick={() => setStep(s => Math.min(6, s + 1))}>Next</button>
<button type='button' aria-pressed={early} style={{ ...btn(early), marginLeft: 12 }} onClick={() => { setEarly(!early); if (!early && step < 2) setStep(2); }}>Start the copy too early</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>Every instance reads and writes the old column.</span>}
{step === 1 && <span data-claude-text-id='say-1'>Version 1 doesn't know the new column, and doesn't need to.</span>}
{step === 2 && !early && <span data-claude-text-id='say-2'>While both run, version 1 saved Buy milk into the old column only, and version 2 saved Call Ada into both. Everyone still reads the old column, so nothing is missing.</span>}
{step === 2 && early && <span data-claude-text-id='say-2e'>The copy has already run, while version 1 was still serving. Then version 1 saved Buy milk, into the old column only. Nobody notices yet.</span>}
{step === 3 && !early && <span data-claude-text-id='say-3'>Version 1 is gone, so every new note goes to both columns. The copy fills in the older ones, and none can slip past it.</span>}
{step === 3 && early && <span data-claude-text-id='say-3e'>The copy is already done, so nothing fills in Buy milk.</span>}
{step === 4 && lost === 0 && <span data-claude-text-id='say-4'>Version 2 reads the old column and version 3 the new one. Every note has both, so both versions see every title.</span>}
{step === 4 && lost > 0 && <span data-claude-text-id='say-4e'>Version 3 reads the new column, where Buy milk is empty. Whenever version 3 answers, the title is missing.</span>}
{step === 5 && lost > 0 && <span data-claude-text-id='say-5e'>Buy milk's title is still in the old column, so running the copy again would bring it back. The next step deletes that column.</span>}
{step === 5 && lost === 0 && <span data-claude-text-id='say-5'>First, the database must let the old column be empty, or version 4 can't add a note. Version 3 still writes to it, so don't drop it yet.</span>}
{step === 6 && lost > 0 && <span data-claude-text-id='say-6e'>Dropping the old column deletes the only copy of Buy milk's title. Now it's gone for good.</span>}
{step === 6 && lost === 0 && <span data-claude-text-id='say-6'>Only version 4 is left, and it never touches the old column. Now it can go.</span>}
</div>
</div>
</div>;
};
