const HIGH = 9, CALL = 4;
const RULES = [{ id: 'fcfs', name: 'First come, first served' }, { id: 'scan', name: 'SCAN' }, { id: 'look', name: 'LOOK' }];
const trip = (rule, call) => {
let left = call ? [5, 2, 8, CALL] : [5, 2, 8], floor = 0, dir = 1;
const path = [{ floor: 0, open: false }];
const move = by => { floor += by; path.push({ floor, open: false }); };
const stop = () => { path.push({ floor, open: true }); path.push({ floor, open: false }); left = left.filter(f => f !== floor); };
if (rule === 'fcfs') { while (left.length > 0) { const to = left.at(0); while (floor !== to) move(Math.sign(to - floor)); stop(); } return path; }
while (true) {
const ahead = left.some(f => (f - floor) * dir > 0), wall = dir > 0 ? floor === HIGH : floor === 0, turns = rule === 'scan' ? wall : !ahead;
if (left.includes(floor) && (floor !== CALL || dir < 0 || turns)) { stop(); continue; }
if (rule === 'scan' ? !wall : ahead) { move(dir); continue; }
if (left.length === 0) return path;
dir = -dir;
}
};
const floorsOf = path => path.slice(1).reduce((n, p, i) => n + Math.abs(p.floor - path.at(i).floor), 0);
const stopsOf = path => path.filter(p => p.open).length;
const passesOf = path => path.map((p, step) => ({ ...p, step })).filter(p => p.floor === CALL && p.step > 0 && p.step < path.length - 1 && path.at(p.step - 1).floor !== CALL && path.at(p.step + 1).floor !== CALL);
export default () => {
const [rule, setRule] = useState('look');
const [call, setCall] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const path = trip(rule, call), X = s => 152 + s * 22, Y = f => 92 + (HIGH - f) * 25;
const others = RULES.filter(r => r.id !== rule).map(r => `${r.name}: ${floorsOf(trip(r.id, call))}`), name = RULES.find(r => r.id === rule).name;
const pressed = f => f === 5 ? 'pressed 1st' : f === 2 ? 'pressed 2nd' : f === 8 ? 'pressed 3rd' : f === CALL && call ? 'DOWN, last' : '';
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const passes = call ? passesOf(path) : [];
return <div>
<svg viewBox='0 0 760 376' role='img' aria-label='LOOK goes no further than its last stop, and picks up a DOWN call on the way back' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>LOOK goes no further than its last stop, and picks up a DOWN call on the way back</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One car, from floor 0. A dot: its doors open. A hollow dot: it passes the DOWN call, doors closed.</text>
<g data-claude-anchor='floors'>{[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map(f => <g key={f}><path d={`M144 ${Y(f)}H736`} stroke='var(--cds-chart-grid)' strokeWidth='1'/><text x='24' y={Y(f) + 4} fontWeight={pressed(f) ? 600 : 400} fill={pressed(f) ? ink : quiet}>{f}</text><text x='46' y={Y(f) + 4} fontSize='12' fill={ink}>{pressed(f)}</text></g>)}<text data-claude-text-id='floor-name' x='24' y='74' fontSize='12' fill={quiet}>floor</text></g>
<g data-claude-anchor='steps' fontSize='12'>{[0, 5, 10, 15, 20, 25].map(s => <text key={s} x={X(s)} y={Y(0) + 24} textAnchor='middle' fill={quiet}>{s}</text>)}<text data-claude-text-id='steps' x='144' y={Y(0) + 40} fill={quiet}>steps: one floor, or opening, or closing the doors</text></g>
<path d={path.map((p, s) => `${s === 0 ? 'M' : 'L'}${X(s)} ${Y(p.floor)}`).join('')} fill='none' stroke={accent} strokeWidth='2.5' strokeLinejoin='round'/>
<g data-claude-anchor='stops'>{path.map((p, s) => p.open ? <circle key={s} cx={X(s)} cy={Y(p.floor)} r='6' fill={accent}/> : null)}{passes.map(p => <circle key={`pass${p.step}`} cx={X(p.step)} cy={Y(p.floor)} r='5' fill={page} stroke={ink} strokeWidth='1.75'/>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${name}: ${floorsOf(path)} floors, ${stopsOf(path)} stops (${others.join('; ')})`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{RULES.map(r => <button key={r.id} type='button' aria-pressed={r.id === rule} style={btn(r.id === rule)} onClick={() => setRule(r.id)}>{r.name}</button>)}
<button type='button' aria-pressed={call} style={{ ...btn(call), marginLeft: 12 }} onClick={() => setCall(on => !on)}>DOWN pressed on floor 4</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{rule === 'look' && call && <span data-claude-text-id='say-look-call'>Going up, the car passes floor 4: whoever waits there wants to go down. Floor 8 is its last stop that way, so it turns there and opens at 4 coming back.</span>}
{rule === 'look' && !call && <span data-claude-text-id='say-look'>The car goes no further than floor 8, its last stop, and waits there.</span>}
{rule === 'scan' && call && <span data-claude-text-id='say-scan-call'>The car goes on to floor 9 with nobody there, opens at floor 4 coming down, and goes on to floor 0 with nobody there either.</span>}
{rule === 'scan' && !call && <span data-claude-text-id='say-scan'>After its last stop, the car still goes on to floor 9, with nobody there.</span>}
{rule === 'fcfs' && call && <span data-claude-text-id='say-fcfs-call'>The car takes the buttons in the order they were pressed. It passes floor 4 three times before that call's turn comes.</span>}
{rule === 'fcfs' && !call && <span data-claude-text-id='say-fcfs'>The car takes the buttons in the order they were pressed: up to 5, back down to 2, and up again to 8.</span>}
</div>
</div>
</div>;
};
