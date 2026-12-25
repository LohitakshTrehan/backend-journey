const fresh = () => ({ status: 'pending', ok: 0, back: 0, posts: [], did: 'none' });
const deliver = (s, kind) => {
const seen = kind === 'succeeded' ? s.ok > 0 : s.back > 0;
const n = kind === 'succeeded' ? { ...s, ok: s.ok + 1 } : { ...s, back: s.back + 1 };
if (seen) return { ...n, did: 'seen' };
const open = s.status === 'pending';
if (kind === 'succeeded') return open ? { ...n, status: 'succeeded', posts: ['top-up'], did: 'credit' } : { ...n, did: 'old' };
return { ...n, status: 'refunded', posts: ['top-up', 'refund'], did: open ? 'both' : 'back' }; };
const wallet = s => s.posts.reduce((sum, p) => sum + (p === 'top-up' ? 2000 : -2000), 0);
const touched = did => did === 'credit' ? ['succeeded', 'evt_1', 'top-up'] : did === 'back' ? ['refunded', 'evt_2', 'refund'] : did === 'both' ? ['refunded', 'evt_2', 'top-up', 'refund'] : did === 'old' ? ['evt_1'] : [];
const arrived = n => n === 0 ? 'still on its way' : n === 1 ? 'arrived once, recorded' : `arrived ${n} times, recorded once`;
const result = s => `Payment: ${s.status}. Alice's wallet: $${(wallet(s) / 100).toFixed(2)}`;
export default () => {
const [s, setS] = useState(() => deliver(fresh(), 'refunded'));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const hot = what => touched(s.did).includes(what), clean = s.ok + s.back === 0;
const tile = (x, y, w, on, name, dash) => <rect x={x} y={y} width={w} height='50' rx='8' fill={hot(name) ? accent : on ? tint : 'none'} fillOpacity={hot(name) ? 0.14 : 1} stroke={hot(name) ? accent : edge} strokeWidth={hot(name) ? 2 : 1.25} strokeDasharray={dash && !on ? '4 4' : 'none'}/>;
const word = (x, y, on, say) => <text x={x} y={y} textAnchor='middle' fontWeight={on ? 600 : 400} fill={on ? ink : quiet}>{say}</text>;
const state = (x, name) => <g>{tile(x, 74, 156, s.status === name, name, false)}{word(x + 78, 104, s.status === name, name)}</g>;
const event = (x, id, type, n) => <g>{tile(x, 156, 254, n > 0, id, true)}{word(x + 127, 177, n > 0, `${id} · ${type}`)}<text x={x + 127} y='195' textAnchor='middle' fontSize='12' fill={quiet}>{arrived(n)}</text></g>;
const post = (x, name, amount) => <g>{tile(x, 238, 156, s.posts.includes(name), name, true)}{word(x + 78, 268, s.posts.includes(name), s.posts.includes(name) ? `${name} ${amount}` : `no ${name} yet`)}</g>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 312' role='img' aria-label='In either order, and however often they arrive, the two events end the same way' fontSize='13'>
<defs><marker id='webhook-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>In either order, and however often they arrive, the two events end the same way</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Alice's $20 top-up. Blue is what the last delivery changed, grey what was there before it.</text>
<g data-claude-anchor='payment'><text data-claude-text-id='payment' x='24' y='96' fontWeight='600' fill={ink}>The payment</text><text data-claude-text-id='payment-sub' x='24' y='114' fontSize='12' fill={quiet}>only moves forward</text>{state(200, 'pending')}{state(390, 'succeeded')}{state(580, 'refunded')}<path d='M360 99H386' fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#webhook-arrow)'/><path d='M550 99H576' fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#webhook-arrow)'/></g>
<g data-claude-anchor='events'><text data-claude-text-id='events' x='24' y='178' fontWeight='600' fill={ink}>Event ids seen</text><text data-claude-text-id='events-sub' x='24' y='196' fontSize='12' fill={quiet}>each is handled once</text>{event(200, 'evt_1', 'charge.succeeded', s.ok)}{event(482, 'evt_2', 'charge.refunded', s.back)}</g>
<g data-claude-anchor='wallet'><text data-claude-text-id='wallet' x='24' y='260' fontWeight='600' fill={ink}>Alice's wallet</text><text data-claude-text-id='wallet-sub' x='24' y='278' fontSize='12' fill={quiet}>in dollars, as Alice sees it</text>{post(200, 'top-up', '+$20.00')}{post(390, 'refund', '-$20.00')}<text x='658' y='268' textAnchor='middle' fontWeight='600' fill={ink}>{`holds $${(wallet(s) / 100).toFixed(2)}`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(s)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' style={btn(false)} onClick={() => setS(p => deliver(p, 'succeeded'))}>Deliver: succeeded</button>
<button type='button' style={btn(false)} onClick={() => setS(p => deliver(p, 'refunded'))}>Deliver: refunded</button>
<button type='button' style={btn(clean)} disabled={clean} onClick={() => setS(fresh())}>Start over</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.did === 'none' && <span data-claude-text-id='say-none'>The provider has charged the card, and then refunded it. Neither event has reached us, so no money has moved in the ledger.</span>}
{s.did === 'both' && <span data-claude-text-id='say-both'>The refund came first. Only a charge that succeeded can be refunded, so the ledger adds the $20 and takes it back, together.</span>}
{s.did === 'credit' && <span data-claude-text-id='say-credit'>The charge succeeded, so the ledger adds $20 to Alice's wallet.</span>}
{s.did === 'back' && <span data-claude-text-id='say-back'>The top-up was already there, so the ledger only takes the $20 back.</span>}
{s.did === 'old' && <span data-claude-text-id='say-old'>A new id, so it's recorded. But the payment is already past succeeded, so no money moves.</span>}
{s.did === 'seen' && <span data-claude-text-id='say-seen'>This id was recorded the first time, so nothing changes, whatever the event says.</span>}
</div>
</div>
</div>;
};
