const HOLDS = 20, REFILL = 10;
const full = s => Math.min(HOLDS, s.tokens + (s.now - s.ts) * REFILL / 1000);
const take = s => { const tokens = full(s); return tokens >= 1 ? { ...s, tokens: tokens - 1, ts: s.now, passed: s.passed + 1 } : { ...s, tokens, ts: s.now }; };
const send = (s, n) => Array.from({ length: n }).reduce(take, { ...s, sent: n, sentAt: s.now, passed: 0, did: 'send' });
const pause = (s, ms) => ({ ...s, now: s.now + ms, did: 'wait' });
const first = () => pause(send({ tokens: HOLDS, ts: 0, now: 0 }, 15), 1000);
const secs = ms => `${(ms / 1000).toFixed(1)} s`;
const count = n => n === 1 ? '1 token' : `${n} tokens`;
export default () => {
const [s, setS] = useState(first);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const now = full(s), gained = now - s.tokens, idle = s.now - s.ts, over = s.tokens + idle * REFILL / 1000 > HOLDS, refused = s.sent - s.passed;
const X = i => 24 + i * 35.8;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 306' role='img' aria-label='Nothing refills the bucket: the next request works out what it gained' fontSize='13'>
<defs><marker id='bucket-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Nothing refills the bucket: the next request works out what it gained</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Holds 20 tokens, gains 10 a second. Redis stores two numbers, and only a request changes them.</text>
<g data-claude-anchor='last-sent'><text x='24' y='88' fontWeight='600' fill={ink}>{`${s.sent > 1 ? 'Page load' : 'One request'}, at ${secs(s.sentAt)}`}</text>{Array.from({ length: s.sent }, (_, i) => i < s.passed ? <circle key={i} cx={196 + i * 17} cy='84' r='6' fill={accent}/> : <circle key={i} cx={196 + i * 17} cy='84' r='5.2' fill='none' stroke={bad} strokeWidth='1.6'/>)}<text x={196 + s.sent * 17 + 2} y='88' fill={ink}>{refused === 0 ? `${s.passed} passed` : s.passed === 0 ? `${refused} refused` : `${s.passed} passed, ${refused} refused`}</text></g>
<g data-claude-anchor='stored'><rect x='24' y='110' width='246' height='88' rx='8' fill={idle === 0 ? accent : 'none'} fillOpacity='0.12' stroke={idle === 0 ? accent : edge} strokeWidth={idle === 0 ? 2 : 1.25}/><text data-claude-text-id='in-redis' x='40' y='132' fontWeight='600' fill={ink}>Stored in Redis</text><text data-claude-text-id='tokens' x='40' y='156' fill={quiet}>tokens</text><text x='150' y='156' fontWeight='600' fill={ink}>{s.tokens}</text><text data-claude-text-id='counted' x='40' y='180' fill={quiet}>last counted at</text><text x='150' y='180' fontWeight='600' fill={ink}>{secs(s.ts)}</text></g>
<path d='M270 154H328' fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#bucket-arrow)'/>
<g data-claude-anchor='worked-out'><rect x='330' y='110' width='406' height='88' rx='8' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray='5 4'/><text data-claude-text-id='next-request' x='346' y='132' fontWeight='600' fill={ink}>What a request would work out now</text><text x='346' y='156' fill={quiet}>{`the time is ${secs(s.now)}, so ${secs(idle)} has passed`}</text><text x='346' y='180' fill={ink}>{`${s.tokens} + ${secs(idle)} × 10 = ${s.tokens + idle * REFILL / 1000}${over ? `, but it holds ${HOLDS}` : ''}`}</text></g>
<g data-claude-anchor='cells'>{Array.from({ length: HOLDS }, (_, i) => <rect key={i} x={X(i)} y='224' width='31' height='36' rx='6' fill={i < s.tokens ? accent : 'none'} fillOpacity='0.16' stroke={i < now ? accent : edge} strokeWidth={i < now ? 2 : 1.25} strokeDasharray={i < now && i >= s.tokens ? '4 3' : 'none'}/>)}<text x='24' y='282' fontSize='12' fill={quiet}>{gained > 0 ? `Solid: ${count(s.tokens)} stored. Dashed: ${count(gained)} gained since, and written nowhere yet.` : `Solid: ${count(s.tokens)} stored.`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{gained > 0 ? `Redis says ${count(s.tokens)}. A request now would find ${now}` : `Redis says ${count(s.tokens)}, and a request now would find the same`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(false)} onClick={() => setS(p => send(p, 15))}>Page load: 15 at once</button>
<button type='button' style={btn(false)} onClick={() => setS(p => send(p, 1))}>One request</button>
<button type='button' disabled={now === HOLDS} style={btn(now === HOLDS)} onClick={() => setS(p => pause(p, 100))}>Wait 100 ms</button>
<button type='button' disabled={now === HOLDS} style={btn(now === HOLDS)} onClick={() => setS(p => pause(p, 1000))}>Wait 1 s</button>
<button type='button' style={btn(false)} onClick={() => setS(first())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.did === 'wait' && now < HOLDS && <span>{`Waiting changed nothing in Redis. The next request adds the dashed ${gained === 1 ? 'token' : 'tokens'} itself, before it takes one.`}</span>}
{s.did === 'wait' && now === HOLDS && <span data-claude-text-id='say-full'>The bucket is full, so waiting longer adds nothing. Redis still holds the old numbers.</span>}
{s.did === 'send' && refused === 0 && <span data-claude-text-id='say-passed'>A request adds what the bucket has gained since the stored time, takes a token, and writes both numbers back.</span>}
{s.did === 'send' && refused > 0 && <span data-claude-text-id='say-refused'>A request that finds less than one token is refused. It still writes both numbers back.</span>}
</div>
</div>
</div>;
};
