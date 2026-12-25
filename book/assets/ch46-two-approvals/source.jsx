const LIMIT = 15;
const start = () => ({ status: 'waiting', steps: 3, pending: true, age: 0, server: 'none', asks: [], say: 'start' });
const isFree = s => s.status === 'waiting' || (s.status === 'running' && s.pending && s.age > LIMIT);
const approve = (s, tab, saw) => {
const same = saw === s.steps, open = isFree(s), ok = same && open, was = s.status, stale = was === 'running' && open;
const ask = { tab, saw, ok, same, open, was, stale, steps: s.steps, n: s.asks.length + 1 };
const say = ok ? (stale ? 'again' : 'ok') : was === 'done' ? 'over' : open ? 'step' : 'held';
return { ...s, ...(ok ? { status: 'running', age: 0, server: 'working', holder: tab } : {}), asks: [...s.asks, ask], say };
};
const makeChange = s => ({ ...s, status: 'done', steps: s.steps + 1, pending: false, server: 'finished', winner: s.holder, say: 'made' });
const die = s => ({ ...s, server: 'dead', say: 'dead' });
const wait = s => ({ ...s, age: 16, say: 'stale' });
const TABS = [{ id: 'A', name: 'Tab A', saw: 3 }, { id: 'B', name: 'Tab B', saw: 3 }, { id: 'old', name: 'Old tab', saw: 2 }];
const taken = s => s.asks.filter(a => a.ok).at(-1);
const shown = (s, tab) => s.asks.filter(a => a.tab === tab && (s.winner !== tab || a.ok)).at(-1);
const fate = (s, a) => !a.ok ? (a.was === 'waiting' ? '409, it moved on' : a.was === 'done' ? '409, it\'s done' : '409, it\'s running') : a !== taken(s) || s.server === 'dead' ? 'its server died' : s.server === 'working' ? 'no answer yet' : '200, done';
const reason = a => a.was === 'waiting' ? 'the run has moved on' : `the run is ${a.was}`;
export default () => {
const [s, setS] = useState(() => approve(approve(start(), 'Tab A', 3), 'Tab B', 3));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const last = s.asks.at(-1), dead = s.server === 'dead', working = s.server === 'working', fresh = s.asks.length === 0, test = s.say === 'made' ? taken(s) : last;
const Y = i => 76 + i * 76;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const head = s.say === 'start' ? 'The run waits for an approval that saw step 3' : s.say === 'made' ? 'The change is saved, and the run is done at step 4' : s.say === 'dead' ? 'The server died, and the row still says running' : s.say === 'stale' ? 'Running for over 15 minutes: an approval may take it again' : last.ok ? `${last.tab} takes the run, and waits for its answer` : `${last.tab} is turned away: 409, ${reason(last)}`;
return <div>
<svg viewBox='0 0 760 352' role='img' aria-label='An approval goes through only if the run is still what you saw' fontSize='13'>
<defs><marker id='claim-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>An approval goes through only if the run is still what you saw</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each approval names the step its tab shows, and goes to a server, which checks this row.</text>
<g data-claude-anchor='tabs'>{TABS.map((t, i) => { const mine = shown(s, t.name), won = s.winner === t.name, now = s.say === 'made' ? won : last && last.tab === t.name, code = s.say === 'made' ? '200' : last && !last.ok ? '409' : ''; return <g key={t.id}><rect x='24' y={Y(i)} width='210' height='64' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text x='38' y={Y(i) + 26} fontWeight='600' fill={ink}>{t.name}</text><text x='220' y={Y(i) + 26} textAnchor='end' fill={quiet}>{won ? `shows step ${s.steps}` : `shows step ${t.saw}`}</text><text x='38' y={Y(i) + 48} fontSize='12' fill={mine ? ink : quiet}>{mine ? `approval ${mine.n}: ${fate(s, mine)}` : 'not approved here yet'}</text>{now && <g><path d={`M236 ${Y(i) + 32}H296`} stroke={quiet} strokeWidth='1.5' markerStart={code ? 'url(#claim-arrow)' : 'none'} markerEnd='url(#claim-arrow)'/><text x='265' y={Y(i) + 24} textAnchor='middle' fontWeight={code ? 600 : 400} fill={code ? ink : quiet}>{code || `step ${last.saw}`}</text></g>}</g>; })}</g>
<g data-claude-anchor='row'><rect x='298' y='76' width='226' height='216' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/><text data-claude-text-id='row-name' x='314' y='104' fontWeight='600' fill={ink}>The run's row, now</text>
<g fill={quiet}><text data-claude-text-id='k-status' x='314' y='146'>status</text><text data-claude-text-id='k-steps' x='314' y='184'>steps</text><text data-claude-text-id='k-pending' x='314' y='222'>pending</text><text data-claude-text-id='k-changed' x='314' y='260'>changed</text></g>
<g fill={ink}><text x='382' y='146' fontWeight='600'>{s.status}</text><text x='382' y='184' fontWeight='600'>{s.steps}</text><text x='382' y='222'>{s.pending ? 'tag_note, holiday' : 'nothing'}</text><text x='382' y='260'>{s.age > LIMIT ? 'over 15 min ago' : 'just now'}</text></g></g>
<g data-claude-anchor='server'><rect x='588' y='140' width='148' height='88' rx='8' fill={dead ? bad : working ? 'none' : tint} fillOpacity={dead ? 0.12 : 1} stroke={dead ? bad : edge} strokeWidth={dead ? 2 : 1.25}/><text data-claude-text-id='server-name' x='662' y='176' textAnchor='middle' fontWeight='600' fill={ink}>The winner's server</text><text x='662' y='200' textAnchor='middle' fontSize='12' fill={ink}>{dead ? 'died' : working ? 'makes the change' : s.server === 'finished' ? 'has finished' : 'no winner yet'}</text>{working && <path d='M586 184H526' stroke={quiet} strokeWidth='1.5' markerEnd='url(#claim-arrow)'/>}{working && <text data-claude-text-id='takes' x='554' y='176' textAnchor='middle' fontSize='12' fill={quiet}>takes it</text>}</g>
{test && <g data-claude-anchor='tests'><text x='24' y='326' fontWeight='600' fill={ink}>{`${test.tab}'s approval`}</text><text x='190' y='326' fill={ink}>{test.same ? `Same step? Yes, ${test.saw}.` : `Same step? No, ${test.saw} isn't ${test.steps}.`}</text><text x='404' y='326' fill={ink}>{test.stale ? 'Free to take? Yes, running for over 15 min.' : test.open ? 'Free to take? Yes, it was waiting.' : `Free to take? No, it was ${test.was}.`}</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{head}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={s.winner === 'Tab A'} style={btn(s.winner === 'Tab A')} onClick={() => setS(v => approve(v, 'Tab A', 3))}>Approve in tab A</button>
<button type='button' disabled={s.winner === 'Tab B'} style={btn(s.winner === 'Tab B')} onClick={() => setS(v => approve(v, 'Tab B', 3))}>Approve in tab B</button>
<button type='button' style={btn(false)} onClick={() => setS(v => approve(v, 'Old tab', 2))}>Approve in the old tab</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={!working} style={btn(!working)} onClick={() => setS(makeChange)}>The change is made</button>
<button type='button' disabled={!working} style={btn(!working)} onClick={() => setS(die)}>The server dies</button>
<button type='button' disabled={!dead || s.age > LIMIT} style={btn(!dead || s.age > LIMIT)} onClick={() => setS(wait)}>15 minutes pass</button>
<button type='button' disabled={fresh} style={btn(fresh)} onClick={() => setS(start())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.say === 'start' && <span data-claude-text-id='say-start'>Tabs A and B show the pending change. The old tab still shows an earlier one, from step 2.</span>}
{s.say === 'ok' && <span data-claude-text-id='say-ok'>The row was waiting, at the step this tab shows. One statement checks both and makes it running, so only one approval can win.</span>}
{s.say === 'again' && <span data-claude-text-id='say-again'>The change was still pending and the run looked abandoned, so this approval takes it over. If the tag was already added, adding it again changes nothing.</span>}
{s.say === 'held' && <span data-claude-text-id='say-held'>An earlier approval took the run. For 15 minutes after that, nobody else can take it, whether its server is busy or dead.</span>}
{s.say === 'step' && <span data-claude-text-id='say-step'>The run is free to take, but not from a tab that shows another step's changes.</span>}
{s.say === 'over' && <span data-claude-text-id='say-over'>The run is over, so there's nothing left to approve.</span>}
{s.say === 'made' && <span data-claude-text-id='say-made'>The result went back to the model, which answered: that's step 4. The approval that won gets its 200 now, with the answer. The other tabs don't know yet.</span>}
{s.say === 'dead' && <span data-claude-text-id='say-dead'>Nothing in the row says so: a dead server looks like a slow one. The change is still pending, and the approval that won never gets an answer.</span>}
{s.say === 'stale' && <span data-claude-text-id='say-stale'>No run takes this long, so its server must be gone.</span>}
</div>
</div>
</div>;
};
