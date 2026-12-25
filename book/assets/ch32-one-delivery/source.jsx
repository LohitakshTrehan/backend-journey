const MOST = 5;
const fresh = () => ({ gen: 0, status: 'pending', next: 'now', tries: [], inbox: [], last: 'fresh' });
const keyOf = s => `9001:ada:email:${s.gen}`;
const known = s => s.inbox.includes(s.gen);
const send = (s, what) => {
const n = s.tries.length + 1, had = known(s), goes = (what === 'ok' || what === 'lost') && !had, inbox = goes ? [...s.inbox, s.gen] : s.inbox, id = `email-${inbox.indexOf(s.gen) + 1}`;
const status = what === 'ok' ? 'sent' : what === '400' || n === MOST ? 'dead' : 'pending';
const next = status !== 'pending' ? 'none' : what === '429' ? 'in 30 to 60 s' : `in 0 to ${2 ** (n - 1)} s`;
const did = goes ? `sends ${id}` : what === 'ok' || what === 'lost' ? 'knows the key: sends nothing' : what === '400' ? 'refuses it' : 'sends nothing';
const hears = what === 'ok' ? `sent, ${id}` : what === 'lost' ? 'nothing, for 5 s' : what === '429' ? '429, wait 30 s' : what;
return { ...s, status, next, inbox, tries: [...s.tries, { key: keyOf(s), did, hears, then: status === 'sent' ? 'done' : status === 'dead' ? 'gives up' : `tries again ${next}` }], last: status === 'dead' ? (what === '400' ? 'refused' : inbox.includes(s.gen) ? 'gave-up-sent' : 'gave-up') : what === 'ok' || what === 'lost' ? `${what}-${had ? 'known' : 'new'}` : what };
};
const redrive = s => ({ ...s, gen: s.gen + 1, status: 'pending', next: 'now', tries: [], last: 'redrive' });
const words = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export default () => {
const [s, setS] = useState(() => send(send(fresh(), 'lost'), 'ok'));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', grid = 'var(--cds-chart-grid)';
const over = s.status !== 'pending', no400 = over || known(s), dead = s.status === 'dead';
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 378' role='img' aria-label='A retry reuses its key, so it cannot send a second email; a redrive can' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A retry reuses its key, so it can't send a second email; a redrive can</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One row of the deliveries table. The provider sends one message per key, however often it's asked.</text>
<g data-claude-anchor='row'><rect x='24' y='68' width='712' height='52' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>
<text data-claude-text-id='h-status' x='38' y='88' fontSize='12' fill={quiet}>status</text><text x='38' y='108' fontWeight='600' fill={ink}>{s.status}</text>
<text data-claude-text-id='h-tries' x='138' y='88' fontSize='12' fill={quiet}>tries so far</text><text x='138' y='108' fontWeight='600' fill={ink}>{`${s.tries.length} of ${MOST}`}</text>
<text data-claude-text-id='h-next' x='248' y='88' fontSize='12' fill={quiet}>next try</text><text x='248' y='108' fontWeight='600' fill={ink}>{s.next}</text>
<text data-claude-text-id='h-key' x='392' y='88' fontSize='12' fill={quiet}>idempotency key: event, user, channel, generation</text><text x='392' y='108' fontWeight='600' fill={ink}>{keyOf(s)}</text></g>
<g data-claude-anchor='tries' fontSize='12'><text data-claude-text-id='c-try' x='38' y='148' fill={quiet}>try</text><text data-claude-text-id='c-key' x='76' y='148' fill={quiet}>key sent with it</text><text data-claude-text-id='c-did' x='202' y='148' fill={quiet}>the provider</text><text data-claude-text-id='c-hears' x='392' y='148' fill={quiet}>the dispatcher hears</text><text data-claude-text-id='c-then' x='544' y='148' fill={quiet}>and then</text>
{[0, 1, 2, 3, 4].map(i => { const t = s.tries.at(i), has = i < s.tries.length, y = 176 + i * 28; return <g key={i}><path d={`M24 ${y - 18}H736`} stroke={grid}/><text x='38' y={y} fill={has ? ink : quiet} opacity={has ? 1 : 0.6}>{`${i + 1}`}</text>{has && <rect x='70' y={y - 14} width='116' height='20' rx='5' fill={accent} fillOpacity='0.14'/>}{has && <g fill={ink}><text x='76' y={y} fontWeight='600'>{t.key}</text><text x='202' y={y}>{t.did}</text><text x='392' y={y}>{t.hears}</text><text x='544' y={y}>{t.then}</text></g>}</g>; })}<path d='M24 298H736' stroke={grid}/></g>
<g data-claude-anchor='inbox'><text data-claude-text-id='inbox' x='24' y='336' fontWeight='600' fill={ink}>Ada's inbox</text>{s.inbox.length === 0 && <text data-claude-text-id='empty' x='116' y='336' fill={quiet}>empty</text>}{s.inbox.slice(0, 4).map((g, i) => <g key={g}><rect x={116 + i * 126} y='314' width='116' height='36' rx='8' fill={i === 0 ? accent : bad} fillOpacity='0.12' stroke={i === 0 ? accent : bad} strokeWidth='2'/><text x={174 + i * 126} y='336' textAnchor='middle' fontWeight='600' fill={ink}>{i === 0 ? 'email-1' : `email-${i + 1}, again`}</text></g>)}{s.inbox.length > 4 && <text x='624' y='336' fill={ink}>{`and ${s.inbox.length - 4} more`}</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Tried ${words(s.tries.length, 'time', 'times')}${s.gen > 1 ? ' since the last redrive' : s.gen > 0 ? ' since the redrive' : ''}, ${words(s.inbox.length, 'email', 'emails')} in the inbox`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}><span data-claude-text-id='provider'>The provider</span>
<button type='button' disabled={over} style={btn(over)} onClick={() => setS(o => send(o, 'ok'))}>Sends it</button>
<button type='button' disabled={over} style={btn(over)} onClick={() => setS(o => send(o, 'lost'))}>Sends it, but the answer is lost</button>
<button type='button' disabled={over} style={btn(over)} onClick={() => setS(o => send(o, '503'))}>503</button>
<button type='button' disabled={over} style={btn(over)} onClick={() => setS(o => send(o, '429'))}>429, wait 30 s</button>
<button type='button' disabled={no400} style={btn(no400)} onClick={() => setS(o => send(o, '400'))}>400</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={!dead} style={btn(!dead)} onClick={() => setS(redrive)}>Redrive</button>
<button type='button' disabled={s.last === 'fresh'} style={btn(s.last === 'fresh')} onClick={() => setS(fresh())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.last === 'fresh' && <span data-claude-text-id='say-fresh'>An event has just made this row. Choose what the provider does with the first try.</span>}
{s.last === 'ok-new' && <span data-claude-text-id='say-ok-new'>The provider had never sent a message with this key, so it sent one, and the answer came back.</span>}
{s.last === 'ok-known' && <span data-claude-text-id='say-ok-known'>An earlier try had sent the email, though its answer was lost. The provider knew the key, so it answered with that email's id.</span>}
{s.last === 'lost-new' && <span data-claude-text-id='say-lost-new'>The email went out, and the dispatcher has no way to know. It will try again, with the same key.</span>}
{s.last === 'lost-known' && <span data-claude-text-id='say-lost-known'>The provider knew the key and sent nothing new. That answer was lost too, so the dispatcher still doesn't know.</span>}
{s.last === '503' && <span data-claude-text-id='say-503'>Nothing was sent this time. The wait is random: up to 1 s after the first try, then 2, 4 and 8 s.</span>}
{s.last === '429' && <span data-claude-text-id='say-429'>Nothing was sent this time. The wait is the 30 s the provider asked for, plus a random 0 to 30 s.</span>}
{s.last === 'refused' && <span data-claude-text-id='say-refused'>The request itself is wrong, such as a bad address, so a retry can't help. The row is now a dead letter, for a person to fix and redrive.</span>}
{s.last === 'gave-up' && <span data-claude-text-id='say-gave-up'>Five tries with this key, and none of them sent anything. The row is now a dead letter, for a person to look at.</span>}
{s.last === 'gave-up-sent' && <span data-claude-text-id='say-gave-up-sent'>Five tries with this key, and no answer said that the email went out. It did, so a redrive can send it again.</span>}
{s.last === 'redrive' && <span data-claude-text-id='say-redrive'>The same row, with a new generation and so a new key. To the provider, this is a message it has never seen.</span>}
</div>
</div>
</div>;
};
