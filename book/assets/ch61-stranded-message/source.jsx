const apply = (s, act) => act === 'take' ? { box: s.box.slice(1), flag: s.flag } : act === 'clear' ? { box: s.box, flag: false } : act === 'again' ? { box: s.box, flag: s.box.length > 0 } : act === 'm2' || act === 'm3' ? { box: [...s.box, act], flag: true } : s;
const script = again => [
{ by: 'drain', act: 'take', say: ['takes m1 out, and delivers it'] },
{ by: 'drain', act: 'look', say: ['looks in the mailbox: empty'] },
{ by: 'publisher', act: 'm2', say: ['adds m2. The flag is set,', 'so it starts no drain'] },
{ by: 'drain', act: 'clear', say: ['clears the flag'] },
...(again ? [{ by: 'drain', act: 'again', say: ['looks once more: m2 is there, so', 'it sets the flag, starts a drain'] }, { by: 'drain', act: 'take', say: ['the new drain takes m2 out,', 'and delivers it'] }]
: [{ by: 'drain', act: 'end', say: ['ends, without another look'] }, { by: 'publisher', act: 'm3', say: ['later, adds m3. The flag', 'is clear: it starts a drain'] }])];
const after = (again, n) => script(again).slice(0, n).reduce((s, r) => apply(s, r.act), { box: ['m1'], flag: true });
export default () => {
const [again, setAgain] = useState(false);
const [step, setStep] = useState(5);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const LAST = 6;
const row = (r, i) => { const s = after(again, i + 1), y = 98 + i * 52, x = r.by === 'drain' ? 48 : 528, w = r.by === 'drain' ? 248 : 208, full = s.box.length > 0, lost = r.act === 'end' && full; return <g key={`${again}${i}`} opacity={step > i ? 1 : 0.25}><text x='24' y={y + 27} fontSize='12' fill={quiet}>{i + 1}</text><rect x={x} y={y} width={w} height='44' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>{r.say.map((words, k) => <text key={words} x={x + 12} y={r.say.length === 1 ? y + 27 : y + 19 + k * 17} fill={ink}>{words}</text>)}
<rect x='316' y={y} width='108' height='44' rx='8' fill={lost ? bad : full ? accent : 'none'} fillOpacity='0.12' stroke={lost ? bad : full ? accent : edge} strokeWidth={full ? 2 : 1.25}/><text x='370' y={lost ? y + 19 : y + 27} textAnchor='middle' fontWeight={full ? 600 : 400} fill={full ? ink : quiet}>{full ? s.box.join(', ') : 'empty'}</text>{lost && <text x='370' y={y + 35} textAnchor='middle' fontSize='12' fill={ink}>{'stranded'}</text>}
<rect x='436' y={y} width='72' height='44' rx='8' fill={s.flag ? tint : 'none'} stroke={edge} strokeWidth='1.25'/><text x='472' y={y + 27} textAnchor='middle' fill={ink}>{s.flag ? 'set' : 'clear'}</text></g>; };
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const pick = o => { setAgain(o); setStep(o ? 6 : 5); };
return <div>
<svg viewBox='0 0 760 422' role='img' aria-label='A message can land after the last look and before the flag is cleared' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A message can land after the last look and before the flag is cleared</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The flag says a drain is queued or running. A publisher starts one only if it's clear. Time runs down.</text>
<text data-claude-text-id='h-drain' x='48' y='86' fontWeight='600' fill={ink}>The drain</text><text data-claude-text-id='h-mailbox' x='370' y='86' textAnchor='middle' fontWeight='600' fill={ink}>The mailbox</text><text data-claude-text-id='h-flag' x='472' y='86' textAnchor='middle' fontWeight='600' fill={ink}>The flag</text><text data-claude-text-id='h-publisher' x='528' y='86' fontWeight='600' fill={ink}>A publisher</text>
<g data-claude-anchor='steps'>{script(again).map(row)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{step === 1 && <span data-claude-text-id='is-1'>m1 is delivered</span>}{step === 2 && <span data-claude-text-id='is-2'>The drain has found the mailbox empty</span>}{step === 3 && <span data-claude-text-id='is-3'>m2 is in the mailbox, and nothing was started for it</span>}{step === 4 && <span data-claude-text-id='is-4'>The flag is clear, with m2 still in the mailbox</span>}{step === 5 && !again && <span data-claude-text-id='is-5-stops'>m2 is stranded: nobody is coming for it</span>}{step === 5 && again && <span data-claude-text-id='is-5-again'>The second look finds m2</span>}{step === 6 && !again && <span data-claude-text-id='is-6-stops'>m2 goes out only because m3 came</span>}{step === 6 && again && <span data-claude-text-id='is-6-again'>m2 is delivered</span>}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={!again} style={btn(!again)} onClick={() => pick(false)}>It just stops</button>
<button type='button' aria-pressed={again} style={btn(again)} onClick={() => pick(true)}>It looks once more</button>
</div>
<div style={{ display: 'flex', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={step === 1} style={{ ...btn(false), opacity: step === 1 ? 0.45 : 1 }} onClick={() => setStep(n => Math.max(1, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={{ ...btn(false), opacity: step === LAST ? 0.45 : 1 }} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>The flag is set, because this drain is running.</span>}
{step === 2 && <span data-claude-text-id='say-2'>There's nothing left to deliver, so the drain is about to end. It hasn't cleared the flag yet.</span>}
{step === 3 && <span data-claude-text-id='say-3'>A set flag tells the publisher that a drain is on it. But this one has already looked.</span>}
{step === 4 && <span data-claude-text-id='say-4'>A publisher that comes now finds the flag clear. The one that brought m2 came a moment too early.</span>}
{step === 5 && !again && <span data-claude-text-id='say-5-stops'>Both sides followed the rule, and neither knows. m2 waits until someone publishes to this subscriber again.</span>}
{step === 5 && again && <span data-claude-text-id='say-5-again'>This look sees anything added before the flag was cleared. For anything added after, the publisher finds the flag clear and starts a drain, unless this look already has.</span>}
{step === 6 && !again && <span data-claude-text-id='say-6-stops'>The new drain delivers m2, then m3. With no m3, m2 would still be waiting.</span>}
{step === 6 && again && <span data-claude-text-id='say-6-again'>The new drain ends the same way: it clears the flag, then looks once more.</span>}
</div>
</div>
</div>;
};
