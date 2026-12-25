const CLICKS = [5, 20, 50, 65, 55, 72, 40, 85, 30, 110];
const clock = t => `9:0${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const SAVED = { lines: ['9:00: 3 clicks', '9:01: 1 click', 'watermark 9:00:55'], next: 4 };
const LATER = { lines: ['9:00: sent, forgotten', '9:01: 2 clicks', 'watermark 9:01:02'], next: 7 };
const STEPS = [
{ name: 'Read offsets 0 to 3, then save a checkpoint', reads: [0, 3], memory: SAVED, sends: 0 },
{ name: 'Read offsets 4 to 6: 9:00 fires', reads: [4, 6], memory: LATER, sends: 1 },
{ name: 'Crash', reads: null, memory: null, sends: 1 },
{ name: 'Restore the checkpoint', reads: null, memory: SAVED, sends: 1 },
{ name: 'Read offsets 4 to 6 again: 9:00 fires again', reads: [4, 6], memory: LATER, sends: 2 }];
const sink = (upsert, sends) => { const sent = Array.from({ length: sends }, () => ['9:00: 4 clicks', 'late: offset 6']).flat(); return upsert ? [...new Set(sent)] : sent; };
export default () => {
const [step, setStep] = useState(4);
const [upsert, setUpsert] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const s = STEPS.at(step), rows = sink(upsert, s.sends), again = rows.length > 2, high = step === 0 ? 3 : 6;
const reading = o => s.reads !== null && o >= s.reads.at(0) && o <= s.reads.at(1);
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const box = (x, color) => <rect x={x} y='176' width='220' height='142' rx='8' fill='none' stroke={color} strokeWidth={color === edge ? 1.25 : 2}/>;
const holds = (x, m) => <g>{m.lines.map((l, i) => <text key={l} x={x + 14} y={204 + i * 24} fill={ink}>{l}</text>)}<text x={x + 14} y='300' fontWeight='600' fill={ink}>{`next offset: ${m.next}`}</text></g>;
return <div>
<svg viewBox='0 0 760 342' role='img' aria-label='A replay sends 9:00 a second time: an upsert keeps one row, an append keeps two' fontSize='13'>
<defs><marker id='replay-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A replay sends 9:00 a second time: an upsert keeps one row, an append keeps two</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The same ten clicks, in a log, with a delay of 10 s. Blue: what this step reads. Grey: what was read before.</text>
<g data-claude-anchor='log'>{CLICKS.map((t, o) => <g key={o}><text x={24 + o * 71.6 + 33} y='82' textAnchor='middle' fontSize='12' fill={quiet}>{o === 0 ? 'offset 0' : o}</text><rect x={24 + o * 71.6} y='90' width='66' height='36' rx='6' fill={reading(o) ? accent : o <= high ? tint : 'none'} fillOpacity={reading(o) ? 0.14 : 1} stroke={reading(o) ? accent : edge} strokeWidth={reading(o) ? 2 : 1.25}/><text x={24 + o * 71.6 + 33} y='112' textAnchor='middle' fontSize='12' fill={ink}>{clock(t)}</text></g>)}</g>
<g data-claude-anchor='checkpoint'><text data-claude-text-id='checkpoint' x='24' y='164' fontWeight='600' fill={ink}>Checkpoint, on disk</text>{box(24, step === 0 ? accent : edge)}{holds(24, SAVED)}</g>
<g data-claude-anchor='memory'><text data-claude-text-id='memory' x='270' y='164' fontWeight='600' fill={ink}>Processor, in memory</text>{box(270, s.memory === null ? bad : step === 3 ? accent : edge)}{s.memory !== null && holds(270, s.memory)}{s.memory === null && <text data-claude-text-id='gone' x='380' y='251' textAnchor='middle' fontWeight='600' fill={ink}>gone</text>}</g>
<g data-claude-anchor='sink'><text x='516' y='164' fontWeight='600' fill={ink}>{upsert ? 'Sink: a row per window or late click' : 'Sink: a row for each result'}</text>{box(516, edge)}{rows.map((r, i) => <g key={i}>{i > 1 && <rect x='522' y={186 + i * 32} width='208' height='28' rx='6' fill={bad} fillOpacity='0.12' stroke={bad} strokeWidth='2'/>}<text x='532' y={205 + i * 32} fill={ink}>{r}</text>{i > 1 && <text x='720' y={205 + i * 32} textAnchor='end' fontWeight='600' fill={ink}>again</text>}{upsert && step === 4 && <text x='720' y={205 + i * 32} textAnchor='end' fill={quiet}>written twice</text>}</g>)}{rows.length === 0 && <text data-claude-text-id='empty' x='532' y='205' fill={quiet}>nothing yet</text>}</g>
<g data-claude-anchor='moves' fill='none' stroke={quiet} strokeWidth='1.5'>{step === 0 && <path d='M268 247H248' markerEnd='url(#replay-arrow)'/>}{step === 3 && <path d='M246 247H267' markerEnd='url(#replay-arrow)'/>}{(step === 1 || step === 4) && <path d='M492 247H513' markerEnd='url(#replay-arrow)'/>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step + 1} of 5. ${s.name}${step === 4 ? (upsert ? ', and one row still says 4' : ', and its rows now add up to 8') : ''}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={step === 0} style={btn(false, step === 0)} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === 4} style={{ ...btn(false, step === 4), marginRight: 16 }} onClick={() => setStep(n => Math.min(4, n + 1))}>Next</button>
<button type='button' aria-pressed={upsert} style={btn(upsert, false)} onClick={() => setUpsert(true)}>Upsert by window</button>
<button type='button' aria-pressed={!upsert} style={btn(!upsert, false)} onClick={() => setUpsert(false)}>Append</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-1'>The checkpoint holds the counts together with the next offset to read, 4. After a crash, both go back to this moment.</span>}
{step === 1 && <span data-claude-text-id='say-2'>9:01:12 takes the watermark past 9:01, so 9:00 goes out with 4 clicks. 9:00:40, at offset 6, comes too late and goes out as a late click.</span>}
{step === 2 && <span data-claude-text-id='say-3'>The counts in memory are lost. What was already sent stays in the sink.</span>}
{step === 3 && <span data-claude-text-id='say-4'>The processor is back where it was at offset 4. The sink isn't: it has already heard about 9:00.</span>}
{step === 4 && upsert && <span data-claude-text-id='say-5u'>The same offsets give the same results, and here each one replaces its own row, so the second write changes nothing.</span>}
{step === 4 && !upsert && <span data-claude-text-id='say-5a'>The same offsets give the same results, and this sink takes them for new ones. Inside the processor, nothing is counted twice.</span>}
</div>
</div>
</div>;
};
