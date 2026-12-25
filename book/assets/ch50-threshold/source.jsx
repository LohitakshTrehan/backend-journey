const SETS = {
validation: { name: 'Validation', spam: '020000010000010210000011101003000100000101131102034015032321263202232571133082224405332010', ham: 'i97565213433001000011101100000000000010020000000000000000000000000000000000000000000000000', allSpam: 129, allHam: 990 },
test: { name: 'Test', spam: '000211000010010002010110211000041031010312001302201232231024521325161334407422632c53322310', ham: 'il7566831100022002100000001000010000000000000001020000000000000001000000000000000000000000', allSpam: 162, allHam: 915 } };
const counts = s => Array.from(s).map(c => parseInt(c, 36));
const add = list => list.reduce((a, b) => a + b, 0);
const from = (s, t) => add(counts(s).slice(t - 10));
const measure = (set, t) => { const tp = from(set.spam, t), fp = from(set.ham, t); return { tp, fp, missed: set.allSpam - tp, precision: tp / (tp + fp), recall: tp / set.allSpam }; };
const pct = v => `${(100 * v).toFixed(1)}%`;
export default () => {
const [t, setT] = useState(49);
const [id, setId] = useState('validation');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const set = Object.entries(SETS).find(([k]) => k === id).at(1), m = measure(set, t), low = { spam: set.allSpam - from(set.spam, 10), ham: set.allHam - from(set.ham, 10) };
const X = k => 42 + (k - 10) * 7.6, AXIS = 184, at = X(t) - 3.8;
const dots = (s, up) => counts(s).map((n, i) => { const on = i + 10 >= t, color = on ? (up ? accent : bad) : edge; return <g key={i}>{Array.from({ length: n }, (_, k) => <circle key={k} cx={X(i + 10)} cy={up ? AXIS - 7 - k * 7.2 : AXIS + 7 + k * 7.2} r='2.9' fill={color}/>)}</g>; });
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 394' role='img' aria-label='A higher threshold hides fewer messages from friends, and misses more spam' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A higher threshold hides fewer messages from friends, and misses more spam</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A dot is a real message, at its score. Up: spam. Down: ham. Blue is spam caught, red is ham hidden.</text>
<g data-claude-anchor='messages'>{dots(set.spam, true)}{dots(set.ham, false)}<path d={`M34 ${AXIS}H726`} stroke={edge} strokeWidth='1.25'/></g>
<g data-claude-anchor='threshold'><path d={`M${at} 72V348`} stroke={ink} strokeWidth='2'/><text data-claude-text-id='called-spam' x={at + 8} y='82' fontWeight='600' fill={ink}>called spam</text>{t >= 22 && <text data-claude-text-id='called-ham' x={at - 8} y='82' textAnchor='end' fill={quiet}>called ham</text>}</g>
<g data-claude-anchor='scores' fontSize='12'>{[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(k => <text key={k} x={X(k) - 3.8} y='364' textAnchor='middle' fill={quiet}>{(k / 100).toFixed(1)}</text>)}<text x='24' y='386' fill={quiet}>{`Not drawn, under 0.1: ${low.ham} ham and ${low.spam} spam.`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600 }}>{`${set.name}, at ${(t / 100).toFixed(2)}: precision ${pct(m.precision)}, recall ${pct(m.recall)}`}</div>
<div aria-live='polite' style={{ marginBottom: 12 }}>{`Of ${set.allSpam} spam, ${m.tp} caught and ${m.missed} missed. Of ${set.allHam} ham, ${m.fp} hidden by mistake.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, maxWidth: '100%', whiteSpace: 'nowrap' }}><span style={{ minWidth: 98 }}>{`Threshold: ${(t / 100).toFixed(2)}`}</span><input type='range' min='10' max='90' step='1' value={t} onChange={e => setT(Number(e.target.value))} style={{ width: 260, minWidth: 0, flexShrink: 1, marginRight: 16 }}/></label>
{Object.entries(SETS).map(([k, s]) => <button key={k} type='button' aria-pressed={k === id} style={btn(k === id)} onClick={() => setId(k)}>{s.name}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'validation' && t === 49 && <span data-claude-text-id='say-chosen'>The lab's choice. It tries every validation score as the threshold, and 0.4909 is the lowest one that reaches 98% precision.</span>}
{id === 'validation' && t === 48 && <span data-claude-text-id='say-between'>Nothing changes between 0.48 and 0.49, because no validation message scores there. One step lower, and a third message from a friend is hidden.</span>}
{id === 'validation' && t < 48 && <span data-claude-text-id='say-below'>Under the 98% target. Moving up, recall can only fall. Precision mostly rises, but it dips wherever a step loses only spam.</span>}
{id === 'validation' && t > 49 && <span data-claude-text-id='say-above'>The 98% target is met here too, but going higher never catches more spam. It can only miss more.</span>}
{id === 'test' && t === 49 && <span data-claude-text-id='say-test'>The threshold validation chose, on messages that had no say in it. These are the numbers to report.</span>}
{id === 'test' && t !== 49 && <span data-claude-text-id='say-look'>Only for looking: the test set measures the threshold that validation chose, which is 0.49.</span>}
</div>
</div>
</div>;
};
