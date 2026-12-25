const LAST = 4;
const logsAt = (key, step) => key === 'message' ? { a: { leader: step >= 1 ? ['Q'] : [], follower: step >= 4 ? ['Q'] : [] }, b: { leader: step >= 2 ? ['A'] : [], follower: step >= 3 ? ['A'] : [] } } : { a: { leader: step >= 2 ? ['Q', 'A'] : step >= 1 ? ['Q'] : [], follower: step >= 4 ? ['Q', 'A'] : step >= 3 ? ['Q'] : [] }, b: { leader: [], follower: [] } };
const readerSees = (key, step) => { const logs = logsAt(key, step), all = [...logs.a.follower, ...logs.b.follower]; return { q: all.includes('Q'), a: all.includes('A') }; };
export default () => {
const [step, setStep] = useState(3);
const [key, setKey] = useState('message');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const logs = logsAt(key, step), sees = readerSees(key, step), byMessage = key === 'message', odd = sees.a && !sees.q, W = 124, H = 38;
const words = e => e === 'Q' ? 'When do we ship?' : 'On Friday.';
const slot = (x, y, e, hot) => <g><rect x={x} y={y} width={W} height={H} rx='8' fill={hot ? accent : 'none'} fillOpacity='0.12' stroke={hot ? accent : edge} strokeWidth={hot ? 2 : 1.25} strokeDasharray={e ? 'none' : '4 4'}/>{e && <text x={x + W / 2} y={y + 24} textAnchor='middle' fontSize='12' fill={ink}>{words(e)}</text>}</g>;
const fresh = (now, before, i) => now.length > before.length && i === now.length - 1;
const was = logsAt(key, step - 1), full = logsAt(key, LAST);
const part = (x, log, old, whole) => <g>{whole.leader.map((_, i) => <g key={i}>{slot(x + 76 + i * 134, 108, log.leader.at(i), fresh(log.leader, old.leader, i))}{slot(x + 76 + i * 134, 182, log.follower.at(i), fresh(log.follower, old.follower, i))}{log.leader.length > i && <path d={`M${x + 76 + i * 134 + W / 2} ${108 + H}V180`} fill='none' stroke={line} strokeWidth='1.5' strokeDasharray={log.follower.length > i ? 'none' : '4 4'} markerEnd='url(#order-arrow)'/>}</g>)}</g>;
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 334' role='img' aria-label='Two logs share no order, so an answer can show up before its question' fontSize='13'>
<defs><marker id='order-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Two logs share no order, so an answer can show up before its question</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each follower copies its own leader's log, in order. A dashed arrow is a copy still on its way.</text>
<g data-claude-anchor='partition-a'><rect x='24' y='70' width='348' height='164' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='a' x='38' y='93' fontWeight='600' fill={ink}>Partition A</text><text data-claude-text-id='a-leader' x='38' y='131' fontSize='12' fill={quiet}>leader</text><text data-claude-text-id='a-follower' x='38' y='205' fontSize='12' fill={quiet}>follower</text>{part(24, logs.a, was.a, full.a)}</g>
<g data-claude-anchor='partition-b'><rect x='388' y='70' width='348' height='164' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='b' x='402' y='93' fontWeight='600' fill={ink}>Partition B</text><text data-claude-text-id='b-leader' x='402' y='131' fontSize='12' fill={quiet}>leader</text><text data-claude-text-id='b-follower' x='402' y='205' fontSize='12' fill={quiet}>follower</text>{part(388, logs.b, was.b, full.b)}{!byMessage && <text data-claude-text-id='b-none' x='464' y='168' fontSize='12' fill={quiet}>gets nothing from this conversation</text>}</g>
<g data-claude-anchor='reader'><rect x='24' y='254' width='712' height='56' rx='8' fill={odd ? bad : 'none'} fillOpacity='0.12' stroke={odd ? bad : edge} strokeWidth={odd ? 2 : 1.25}/><text data-claude-text-id='reader' x='38' y='287' fontWeight='600' fill={ink}>A reader of both followers sees</text>{sees.q && <text x='300' y='287' fill={ink}>"When do we ship?"</text>}{sees.a && <text x={sees.q ? 432 : 300} y='287' fill={ink}>"On Friday."</text>}{!sees.q && !sees.a && <text x='300' y='287' fill={quiet}>nothing yet</text>}{odd && <text x='394' y='287' fontWeight='600' fill={ink}>with no question</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${step}. ${step === 1 ? 'The question is written' : step === 2 ? 'The answer is written, a moment later' : odd ? 'The reader sees an answer to nothing' : sees.a ? 'The reader sees both' : 'The reader sees the question first'}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={step === 1} style={btn(false, step === 1)} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={btn(false, step === LAST)} onClick={() => setStep(s => Math.min(LAST, s + 1))}>Next</button></div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13, marginTop: 8 }}>
<button type='button' aria-pressed={byMessage} style={btn(byMessage, false)} onClick={() => setKey('message')}>Key: the message</button>
<button type='button' aria-pressed={!byMessage} style={btn(!byMessage, false)} onClick={() => setKey('conversation')}>Key: the conversation</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{byMessage && step === 1 && <span data-claude-text-id='say-m1'>Its key is its own ID, which happens to belong to partition A.</span>}
{byMessage && step === 2 && <span data-claude-text-id='say-m2'>The answer has another ID, and this one belongs to partition B. Its log knows nothing of A's.</span>}
{byMessage && step === 3 && <span data-claude-text-id='say-m3'>B's follower is up to date, and A's is still behind. Neither has done anything wrong.</span>}
{byMessage && step === 4 && <span data-claude-text-id='say-m4'>A's follower has caught up too. If it had been the faster one, nobody would have noticed.</span>}
{!byMessage && step === 1 && <span data-claude-text-id='say-c1'>Its key is the conversation's ID, which belongs to partition A.</span>}
{!byMessage && step === 2 && <span data-claude-text-id='say-c2'>The answer has the same key, so it goes into the same log, after the question.</span>}
{!byMessage && step === 3 && <span data-claude-text-id='say-c3'>The follower copies the log in order, so the question arrives before the answer.</span>}
{!byMessage && step === 4 && <span data-claude-text-id='say-c4'>However late the follower is, it never shows this answer without its question.</span>}
</div>
</div>
</div>;
};
