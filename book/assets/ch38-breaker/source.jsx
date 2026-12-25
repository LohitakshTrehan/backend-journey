const fresh = () => ({ state: 'closed', t: 0, openedAt: 0, kept: [], sent: [] });
const wait = s => { const t = s.t + 5; return s.state === 'open' && t - s.openedAt >= 5 ? { ...s, t, state: 'half', kept: [] } : { ...s, t }; };
const send = (s, ok) => {
const how = ok ? 'answered' : 'timed out', t = s.t, log = (first, rest, probe) => [...s.sent, { t, probe, marks: [first, rest, rest, rest, rest] }].slice(-4);
if (s.state === 'open') return { ...s, sent: log('refused', 'refused', false) };
if (s.state === 'half') return { ...s, state: ok ? 'closed' : 'open', openedAt: t, kept: [], sent: log(how, 'refused', true) };
let kept = s.kept, open = false;
for (let i = 0; i < 5 && !open; i += 1) { kept = [...kept, { t, bad: !ok }].filter(k => k.t > t - 10); open = kept.length >= 10 && kept.filter(k => k.bad).length / kept.length >= 0.5; }
return { ...s, state: open ? 'open' : 'closed', openedAt: open ? t : s.openedAt, kept: open ? [] : kept, sent: log(how, how, false) };
};
const tally = s => { const now = s.kept.filter(k => k.t > s.t - 10); return { calls: now.length, failed: now.filter(k => k.bad).length }; };
const why = s => { const last = s.sent.at(-1), n = tally(s); if (s.state === 'half') return 'half'; if (s.state === 'open') return last.probe ? 'probe-bad' : last.marks.at(0) === 'refused' ? 'refusing' : 'tripped'; if (n.calls === 0) return last && last.probe ? 'probe-good' : 'empty'; if (n.calls < 10) return 'few'; return n.failed / n.calls >= 0.5 ? 'at-next' : 'fine'; };
export default () => {
const [s, setS] = useState(() => send(send(send(fresh(), true), false), false));
const [ok, setOk] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const n = tally(s), say = why(s), blank = s.sent.length === 0 && s.t === 0;
const box = (x, y, on) => <rect x={x} y={y} width='216' height='62' rx='8' fill={on ? accent : 'none'} fillOpacity={on ? 0.14 : 1} stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/>;
const mark = (how, x, y) => how === 'timed out' ? <path d={`M${x - 5} ${y - 5}l10 10m0 -10l-10 10`} stroke={bad} strokeWidth='2.5' strokeLinecap='round'/> : how === 'answered' ? <circle cx={x} cy={y} r='6' fill={quiet}/> : <circle cx={x} cy={y} r='5.5' fill='none' stroke={quiet} strokeWidth='1.5' strokeDasharray='2.5 2'/>;
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 432' role='img' aria-label='Open, the breaker refuses at once, and Redis gets a rest' fontSize='13'>
<defs><marker id='breaker-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Open, the breaker refuses at once, and Redis gets a rest</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The lab's defaults: open when half of at least 10 calls in 10 s have failed, and probe after 5 s. Blue: its state now.</text>
<g data-claude-anchor='connectors' fill='none' stroke={quiet} strokeWidth='1.5'><path d='M242 111H517' markerEnd='url(#breaker-arrow)'/><path d='M584 144V218H491' markerEnd='url(#breaker-arrow)'/><path d='M490 246H656V145' markerEnd='url(#breaker-arrow)'/><path d='M272 232H132V145' markerEnd='url(#breaker-arrow)'/></g>
<g fontSize='12'><text data-claude-text-id='to-open' x='380' y='101' textAnchor='middle' fill={quiet}>half of at least 10 calls failed</text><text data-claude-text-id='to-half' x='576' y='182' textAnchor='end' fill={quiet}>after 5 s</text><text data-claude-text-id='probe-fails' x='664' y='182' fill={quiet}>probe fails</text><text data-claude-text-id='probe-ok' x='140' y='182' fill={quiet}>probe succeeds</text></g>
<g data-claude-anchor='closed'>{box(24, 80, s.state === 'closed')}<text data-claude-text-id='closed-name' x='132' y='106' textAnchor='middle' fontWeight='600' fill={ink}>Closed</text><text data-claude-text-id='closed-body' x='132' y='126' textAnchor='middle' fontSize='12' fill={ink}>calls go through, outcomes kept</text></g>
<g data-claude-anchor='open'>{box(520, 80, s.state === 'open')}<text data-claude-text-id='open-name' x='628' y='106' textAnchor='middle' fontWeight='600' fill={ink}>Open</text><text data-claude-text-id='open-body' x='628' y='126' textAnchor='middle' fontSize='12' fill={ink}>every call refused at once</text></g>
<g data-claude-anchor='half-open'>{box(272, 202, s.state === 'half')}<text data-claude-text-id='half-name' x='380' y='228' textAnchor='middle' fontWeight='600' fill={ink}>Half-open</text><text data-claude-text-id='half-body' x='380' y='248' textAnchor='middle' fontSize='12' fill={ink}>one probe, the rest refused</text></g>
<g data-claude-anchor='calls'><text data-claude-text-id='calls' x='24' y='306' fontWeight='600' fill={ink}>The latest calls, five at a time</text><text x='736' y='306' textAnchor='end' fontWeight='600' fill={ink}>{`now: ${s.t} s`}</text>
{s.sent.length === 0 && <text data-claude-text-id='no-calls' x='24' y='350' fill={quiet}>none yet</text>}
{s.sent.map((b, i) => <g key={i}><text x={24 + i * 184} y='330' fontSize='12' fill={quiet}>{`at ${b.t} s`}</text>{b.marks.map((how, j) => <g key={j}>{mark(how, 31 + i * 184 + j * 30, 350)}</g>)}{b.probe && <text x={24 + i * 184} y='374' fontSize='12' fill={ink}>probe</text>}</g>)}
<path d='M24 388H736' stroke={edge} strokeWidth='1'/>{mark('answered', 31, 407)}<text data-claude-text-id='key-1' x='44' y='411' fontSize='12' fill={ink}>answered</text>{mark('timed out', 131, 407)}<text data-claude-text-id='key-2' x='144' y='411' fontSize='12' fill={ink}>timed out</text>{mark('refused', 231, 407)}<text data-claude-text-id='key-3' x='244' y='411' fontSize='12' fill={ink}>refused at once: Redis never saw it</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{s.state === 'open' ? `Open until ${s.openedAt + 5} s: every call is refused` : s.state === 'half' ? 'Half-open: the next call is the probe' : n.calls === 0 ? 'Closed, and nothing counted' : `Closed: ${n.calls} calls counted, ${n.failed} failed`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={ok} style={btn(ok, false)} onClick={() => setOk(true)}>Redis answers</button>
<button type='button' aria-pressed={!ok} style={{ ...btn(!ok, false), marginRight: 16 }} onClick={() => setOk(false)}>Redis times out</button>
<button type='button' style={btn(false, false)} onClick={() => setS(p => send(p, ok))}>Send 5 calls</button>
<button type='button' style={btn(false, false)} onClick={() => setS(wait)}>Wait 5 seconds</button>
<button type='button' disabled={blank} style={btn(false, blank)} onClick={() => { setS(fresh()); setOk(true); }}>Start over</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{say === 'tripped' && <span data-claude-text-id='say-tripped'>Of at least 10 calls, half or more had failed, so it opened. From here, only a probe that succeeds can close it.</span>}
{say === 'refusing' && <span data-claude-text-id='say-refusing'>Refused calls cost their callers no wait, and Redis no work. After 5 s open, the breaker lets one call try.</span>}
{say === 'probe-bad' && <span data-claude-text-id='say-probe-bad'>One call went through as the probe, and timed out. The breaker is open for 5 s more.</span>}
{say === 'half' && <span data-claude-text-id='say-half'>Of the next five calls, one goes to Redis. The other four are refused while it's out.</span>}
{say === 'probe-good' && <span data-claude-text-id='say-probe-good'>The probe was answered, so the breaker closed. It starts counting again from nothing.</span>}
{say === 'empty' && <span data-claude-text-id='say-empty'>Calls go through, and the breaker remembers for 10 s how each one ended.</span>}
{say === 'few' && <span data-claude-text-id='say-few'>With fewer than 10 calls to judge by, it stays closed, even if every one failed.</span>}
{say === 'fine' && <span data-claude-text-id='say-fine'>Fewer than half have failed, so every call still goes through.</span>}
{say === 'at-next' && <span data-claude-text-id='say-at-next'>Older calls have left the 10 s, and at least half of the rest failed. It's still closed only because the breaker checks as a call ends.</span>}
</div>
</div>
</div>;
};
