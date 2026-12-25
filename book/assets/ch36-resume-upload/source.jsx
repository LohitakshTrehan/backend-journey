const HAS = [[], [], [1], [1], [1, 2, 3], [1, 2, 3]];
const holds = step => { const has = HAS.at(step); return step === 5 || step === 0 ? 'one object, 11 MiB' : has.length === 0 ? 'no parts yet' : has.length === 1 ? 'part 1 of 3' : 'parts 1, 2 and 3 of 3'; };
export default () => {
const [step, setStep] = useState(0);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const B = 176, A = 402, S = 612, now = step === 0 ? 3 : step;
const band = (n, y, h) => now === n && <rect x='24' y={y} width='712' height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>;
const dim = n => step === 0 || n <= step ? 1 : 0.25;
const ask = (x1, x2, y, both) => <path d={`M${x1} ${y}H${x2}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#resume-arrow)' markerStart={both ? 'url(#resume-arrow)' : undefined}/>;
const bytes = (x2, y) => <path d={`M${B} ${y}H${x2}`} fill='none' stroke={line} strokeWidth='6'/>;
const tip = y => <path d={`M${S - 16} ${y - 9}L${S - 2} ${y}L${S - 16} ${y + 9}z`} fill={line}/>;
const app = (y, h) => <rect x={A - 6} y={y} width='12' height={h} rx='3' fill={tint} stroke={edge} strokeWidth='1.25'/>;
const slots = (y, has) => [1, 2, 3].map(n => <g key={n}><rect x={600 + n * 30} y={y} width='26' height='24' rx='5' fill={has.includes(n) ? tint : 'none'} stroke={edge} strokeWidth='1.25' strokeDasharray={has.includes(n) ? 'none' : '3 3'}/>{has.includes(n) && <text x={613 + n * 30} y={y + 17} textAnchor='middle' fontWeight='600' fill={ink}>{n}</text>}</g>);
const head = (x, w) => <rect x={x - w / 2} y='64' width={w} height='28' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 494' role='img' aria-label='The browser remembers one id; the store remembers the parts' fontSize='13'>
<defs><marker id='resume-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The browser remembers one id; the store remembers the parts</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>An 11 MiB file in parts of 5, 5 and 1 MiB. Time runs down, and thick arrows carry the file's bytes.</text>
{band(1, 102, 82)}{band(2, 190, 66)}{band(3, 262, 82)}{band(4, 350, 40)}{band(5, 396, 82)}
<path d={`M${B} 92V478M${S} 92V478`} fill='none' stroke={edge} strokeWidth='1.25'/>
<g data-claude-anchor='parties'>{head(B, 88)}{head(A, 96)}{head(S, 104)}<text data-claude-text-id='browser' x={B} y='83' textAnchor='middle' fontWeight='600' fill={ink}>Browser</text><text data-claude-text-id='app' x={A} y='83' textAnchor='middle' fontWeight='600' fill={ink}>Notes app</text><text data-claude-text-id='store' x={S} y='83' textAnchor='middle' fontWeight='600' fill={ink}>Object store</text></g>
<g data-claude-anchor='start' opacity={dim(1)}><text data-claude-text-id='one' x='36' y='126' fontWeight='600' fill={ink}>1. Start</text>{app(110, 66)}{ask(B, A - 8, 128)}{ask(A + 8, S - 2, 148, true)}{ask(A - 6, B + 2, 172)}<text data-claude-text-id='start-ask' x='289' y='122' textAnchor='middle' fill={ink}>file name, type, size</text><text data-claude-text-id='start-store' x='507' y='142' textAnchor='middle' fill={ink}>start an upload</text><text data-claude-text-id='start-answer' x='289' y='166' textAnchor='middle' fill={ink}>an id, and 3 signed URLs</text></g>
<g data-claude-anchor='cut-off' opacity={dim(2)}><text data-claude-text-id='two' x='36' y='216' fontWeight='600' fill={ink}>2. Send</text><text data-claude-text-id='two-note' x='36' y='234' fontSize='12' fill={quiet}>the network drops</text>{bytes(S - 14, 218)}{tip(218)}{bytes(300, 242)}<path d='M302 235l14 14M316 235l-14 14' fill='none' stroke={bad} strokeWidth='2.5'/><text data-claude-text-id='part-one' x='394' y='209' textAnchor='middle' fill={ink}>part 1 arrives</text><text data-claude-text-id='cut' x='326' y='247' fill={ink}>parts 2 and 3 are cut off</text>{slots(206, HAS.at(2))}</g>
<g data-claude-anchor='resume' opacity={dim(3)}><text data-claude-text-id='three' x='36' y='286' fontWeight='600' fill={ink}>3. Ask</text><text data-claude-text-id='three-note' x='36' y='304' fontSize='12' fill={quiet}>hours later, perhaps</text>{app(270, 66)}{ask(B, A - 8, 288)}{ask(A + 8, S - 2, 308, true)}{ask(A - 6, B + 2, 332)}<text data-claude-text-id='resume-ask' x='289' y='282' textAnchor='middle' fill={ink}>the id: what's missing?</text><text data-claude-text-id='resume-store' x='507' y='302' textAnchor='middle' fill={ink}>which parts? part 1</text><text data-claude-text-id='resume-answer' x='289' y='326' textAnchor='middle' fill={ink}>fresh URLs for 2 and 3</text></g>
<g data-claude-anchor='rest' opacity={dim(4)}><text data-claude-text-id='four' x='36' y='375' fontWeight='600' fill={ink}>4. Send the rest</text>{bytes(S - 14, 378)}{tip(378)}<text data-claude-text-id='parts-rest' x='394' y='369' textAnchor='middle' fill={ink}>parts 2 and 3</text>{slots(358, HAS.at(4))}</g>
<g data-claude-anchor='finish' opacity={dim(5)}><text data-claude-text-id='five' x='36' y='420' fontWeight='600' fill={ink}>5. Finish</text>{app(404, 66)}{ask(B, A - 8, 422)}{ask(A + 8, S - 2, 442, true)}{ask(A - 6, B + 2, 466)}<text data-claude-text-id='finish-ask' x='289' y='416' textAnchor='middle' fill={ink}>the id: finish it</text><text data-claude-text-id='finish-store' x='507' y='436' textAnchor='middle' fill={ink}>all 3 there? join them</text><text data-claude-text-id='finish-answer' x='289' y='460' textAnchor='middle' fill={ink}>uploaded</text><rect x='630' y='430' width='86' height='24' rx='5' fill={tint} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='whole' x='673' y='447' textAnchor='middle' fontWeight='600' fill={ink}>11 MiB</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step === 0 ? 'At the end' : `After step ${step}`}, the store holds ${holds(step)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={step === 0} style={btn(step === 0)} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === 5} style={btn(step === 5)} onClick={() => setStep(n => Math.min(5, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>In blue: the question that makes resuming work. Press Next to follow the upload from the start.</span>}
{step === 1 && <span data-claude-text-id='say-1'>The app checks what the browser says about the file, and signs one URL for each part. Each works for an hour.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The parts go straight to the store. Say only part 1 gets there whole: the store keeps it, and nothing of the two that are cut off.</span>}
{step === 3 && <span data-claude-text-id='say-3'>The browser sends only the id. The app asks the store what it has, and signs new URLs for the rest, because the first ones may have expired.</span>}
{step === 4 && <span data-claude-text-id='say-4'>Only the missing parts go up. Part 1 isn't sent again.</span>}
{step === 5 && <span data-claude-text-id='say-5'>The store joins the parts into one object. Then the attachment's row becomes uploaded, and its event goes into the outbox, in one commit.</span>}
</div>
</div>
</div>;
};
