const GOOD = [{ id: 'base', name: 'node:22-slim', size: 'most of the 408 MB' }, { id: 'manifest', name: 'package*.json', size: 'tiny' }, { id: 'deps', name: 'npm ci', size: '69 MB' }, { id: 'code', name: 'your code', size: 'under 0.5 MB' }];
const BAD = [{ id: 'base', name: 'node:22-slim', size: 'most of the 408 MB' }, { id: 'code', name: 'your code, package*.json too', size: 'under 0.5 MB' }, { id: 'deps', name: 'npm ci', size: '69 MB' }];
const rebuilt = (steps, change) => { const from = steps.findIndex(s => s.id === change || (s.id === 'code' && change === 'manifest')); return steps.map((s, i) => i >= from); };
export default () => {
const [change, setChange] = useState('code');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const g = rebuilt(GOOD, change), b = rebuilt(BAD, change);
const stack = (x, steps, flags) => steps.map((s, i) => { const y = 282 - i * 50, on = flags.at(i); return <g key={s.id}><rect x={x} y={y} width='340' height='42' rx='8' fill={on ? accent : 'none'} fillOpacity='0.14' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/><text x={x + 16} y={y + 26} fontWeight={on ? 600 : 400} fill={ink}>{s.name}</text><text x={x + 324} y={y + 26} textAnchor='end' fontSize='12' fill={on ? ink : quiet}>{on ? 'rebuilt' : 'from the cache'}</text></g>; });
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 340' role='img' aria-label='A changed layer rebuilds, and so does every layer on top of it' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A changed layer rebuilds, and so does every layer on top of it</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Two orders for the same steps. The first step is at the bottom.</text>
<g data-claude-anchor='good-order'><text data-claude-text-id='good' x='24' y='92' fontWeight='600' fill={ink}>Dependencies first</text>{stack(24, GOOD, g)}</g>
<g data-claude-anchor='bad-order'><text data-claude-text-id='bad' x='396' y='92' fontWeight='600' fill={ink}>Code first</text>{stack(396, BAD, b)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{change === 'code' ? 'Rebuilt in 0.36 s with dependencies first, in 7.2 s with code first' : 'npm ci runs again in both orders'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}><button type='button' aria-pressed={change === 'code'} style={btn(change === 'code')} onClick={() => setChange('code')}>Change one line of code</button><button type='button' aria-pressed={change === 'manifest'} style={btn(change === 'manifest')} onClick={() => setChange('manifest')}>Add a dependency</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{change === 'code' && <span data-claude-text-id='say-code'>Your code changes many times a day. On top, it drags nothing along. Under npm ci, it makes every rebuild install everything again.</span>}
{change === 'manifest' && <span data-claude-text-id='say-dep'>package.json changed, so the install has to run again whichever way you order it. That's rare, and the wait is worth it.</span>}
</div>
</div>
</div>;
};
