const followers = a => a === 'star' ? ['you', 'ada', 'cy', 'di'] : ['you', 'cy'];
const copiedTo = (design, a) => design === 'write' || (design === 'hybrid' && a !== 'star') ? [a, ...followers(a)] : [];
const sources = design => design === 'read' ? ['own', 'ada', 'star'] : design === 'write' ? ['feed'] : ['feed', 'star'];
const fresh = () => ({ posts: [], feeds: ['you', 'ada', 'cy', 'di'].map(who => ({ who, ids: [] })), copies: 0, page: null, last: 'none', to: [] });
const idsIn = (s, from) => from === 'feed' ? s.feeds.find(f => f.who === 'you').ids : s.posts.filter(p => p.by === from).map(p => p.id);
const act = (design, s, action) => {
if (action === 'read') return { ...s, page: sources(design).flatMap(from => idsIn(s, from)).sort((a, b) => b - a), last: 'read', to: [] };
const id = 12 + s.posts.length, to = copiedTo(design, action);
return { ...s, posts: [{ id, by: action }, ...s.posts], feeds: s.feeds.map(f => to.includes(f.who) ? { ...f, ids: [id, ...f.ids] } : f), copies: s.copies + to.length, last: action, to };
};
const replay = (design, log) => log.reduce((s, a) => act(design, s, a), fresh());
const count = (n, one, many) => n === 0 ? `no ${many}` : n === 1 ? `1 ${one}` : `${n} ${many}`;
export default () => {
const [design, setDesign] = useState('hybrid');
const [log, setLog] = useState(['ada', 'star', 'read']);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', page = 'var(--cds-surface-1)';
const s = replay(design, log), read = s.last === 'read', from = sources(design), posted = s.last === 'ada' || s.last === 'star', newest = s.posts.length > 0 ? s.posts.at(0).id : 0, full = s.posts.length === 4;
const by = id => s.posts.find(p => p.id === id).by;
const box = (x, y, w, h, hot) => <g><rect x={x} y={y} width={w} height={h} rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{hot && <rect x={x} y={y} width={w} height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>}</g>;
const chips = (ids, x, y) => ids.map((id, i) => <g key={id}><rect x={x + i * 30} y={y} width='26' height='22' rx='6' fill={posted && id === newest ? accent : page} fillOpacity={posted && id === newest ? 0.2 : 1} stroke={posted && id === newest ? accent : edge} strokeWidth='1.25'/><text x={x + i * 30 + 13} y={y + 15} textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>{id}</text></g>);
const go = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#feed-arrow)'/>;
const rowY = a => a === 'own' ? 119 : a === 'ada' ? 207 : 295, feedY = i => 114 + i * 42, drawn = s.feeds.map((f, i) => s.to.includes(f.who) ? feedY(i) : 0).filter(y => y > 0);
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const title = design === 'hybrid' ? 'Ordinary posts are copied ahead; the star\'s are fetched when you read' : design === 'write' ? 'Every post is copied ahead, into every follower\'s feed' : 'Nothing is copied ahead; every read gathers';
return <div>
<svg viewBox='0 0 760 344' role='img' aria-label={title} fontSize='13'>
<defs><marker id='feed-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
{design === 'hybrid' && <text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Ordinary posts are copied ahead; the star's are fetched when you read</text>}
{design === 'write' && <text data-claude-text-id='title-write' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Every post is copied ahead, into every follower's feed</text>}
{design === 'read' && <text data-claude-text-id='title-read' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Nothing is copied ahead; every read gathers</text>}
<text data-claude-text-id='key' x='24' y='50' fill={quiet}>You and Cy follow Ada, and everyone follows the star. The numbers are post ids.</text>
<g data-claude-anchor='posts'><text data-claude-text-id='posts' x='24' y='84' fontWeight='600' fill={ink}>Posts, in Postgres</text>
{box(24, 96, 238, 46, read && from.includes('own'))}<text data-claude-text-id='own' x='36' y='115' fontWeight='600' fill={ink}>You</text><text data-claude-text-id='own-none' x='36' y='132' fontSize='12' fill={quiet}>no posts</text>
{box(24, 184, 238, 46, read && from.includes('ada'))}<text data-claude-text-id='ada' x='36' y='203' fontWeight='600' fill={ink}>Ada</text><text data-claude-text-id='ada-has' x='36' y='220' fontSize='12' fill={quiet}>2 followers</text>{chips(idsIn(s, 'ada'), 140, 196)}
{box(24, 272, 238, 46, read && from.includes('star'))}<text data-claude-text-id='star' x='36' y='291' fontWeight='600' fill={ink}>The star</text><text data-claude-text-id='star-has' x='36' y='308' fontSize='12' fill={quiet}>everyone follows</text>{chips(idsIn(s, 'star'), 140, 284)}</g>
{design !== 'read' && <g data-claude-anchor='feeds'><text data-claude-text-id='feeds' x='302' y='84' fontWeight='600' fill={ink}>Stored feeds, in Redis</text>{s.feeds.map((f, i) => <g key={f.who}>{box(302, feedY(i) - 18, 228, 36, read ? f.who === 'you' : s.to.includes(f.who))}{chips(f.ids, 404, feedY(i) - 11)}</g>)}<text data-claude-text-id='feed-you' x='314' y='118' fill={ink}>Your feed</text><text data-claude-text-id='feed-ada' x='314' y='160' fill={ink}>Ada's feed</text><text data-claude-text-id='feed-cy' x='314' y='202' fill={ink}>Cy's feed</text><text data-claude-text-id='feed-di' x='314' y='244' fill={ink}>Di's feed</text></g>}
{design === 'read' && <text data-claude-text-id='no-feeds' x='420' y='167' textAnchor='middle' fill={quiet}>no stored feeds</text>}
<g data-claude-anchor='page'><text data-claude-text-id='page' x='596' y='84' fontWeight='600' fill={ink}>Your page</text>{box(596, 96, 140, 222, false)}{(s.page ?? []).map((id, i) => <text key={id} x='610' y={122 + i * 26} fill={ink}>{`${id} · ${by(id) === 'ada' ? 'Ada' : 'the star'}`}</text>)}{s.page === null && <text data-claude-text-id='unread' x='610' y='122' fill={quiet}>not read yet</text>}{s.page !== null && s.page.length === 0 && <text data-claude-text-id='nothing' x='610' y='122' fill={quiet}>nothing yet</text>}{s.page !== null && posted && <text data-claude-text-id='stale' x='610' y='304' fontSize='12' fill={quiet}>from your last read</text>}</g>
<g data-claude-anchor='last-action'>{read && from.map(f => <g key={f}>{f === 'feed' ? go('M530 114H594') : go(`M262 ${rowY(f)}H594`)}</g>)}{read && design === 'hybrid' && <text data-claude-text-id='now' x='420' y='286' textAnchor='middle' fontSize='12' fill={ink}>fetched now</text>}
{drawn.length > 0 && <path d={`M262 ${rowY(s.last)}H282M282 ${Math.min(...drawn)}V${Math.max(rowY(s.last), ...drawn)}`} fill='none' stroke={quiet} strokeWidth='1.5'/>}{drawn.map(y => <g key={y}>{go(`M282 ${y}H300`)}</g>)}
{posted && s.to.length === 0 && <text x='274' y={rowY(s.last) + 4} fill={ink}>not copied</text>}
{design === 'write' && s.posts.some(p => p.by === 'star') && <text data-claude-text-id='own-feed' x='302' y='299' fontSize='12' fill={quiet}>and the star's own feed, not drawn</text>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${count(s.posts.length, 'post', 'posts')}, ${count(s.copies, 'copy', 'copies')} in feeds. `.replace(/^n/, 'N')}{s.page === null ? 'You haven\'t read yet' : `Your read opened ${count(from.length, 'list', 'lists')}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={design === 'read'} style={btn(design === 'read', false)} onClick={() => setDesign('read')}>On read</button>
<button type='button' aria-pressed={design === 'write'} style={btn(design === 'write', false)} onClick={() => setDesign('write')}>On write</button>
<button type='button' aria-pressed={design === 'hybrid'} style={btn(design === 'hybrid', false)} onClick={() => setDesign('hybrid')}>Hybrid</button>
</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 13 }}>
<button type='button' disabled={full} style={btn(false, full)} onClick={() => setLog(l => [...l, 'ada'])}>Ada posts</button>
<button type='button' disabled={full} style={btn(false, full)} onClick={() => setLog(l => [...l, 'star'])}>The star posts</button>
<button type='button' disabled={read} style={btn(false, read)} onClick={() => setLog(l => [...l, 'read'])}>You read</button>
<button type='button' disabled={log.length === 0} style={btn(false, log.length === 0)} onClick={() => setLog([])}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{s.posts.length === 0 && <span data-claude-text-id='say-none'>Nobody has posted yet. Let Ada or the star post.</span>}
{read && newest > 0 && design === 'read' && <span data-claude-text-id='say-read-read'>Your read opened your own posts, Ada's and the star's, and merged them. If you followed 500 people, every read would open 501 lists.</span>}
{read && newest > 0 && design === 'write' && <span data-claude-text-id='say-write-read'>Your feed was merged before you came, so one list is enough, however many people you follow. It holds ids: one more lookup fetches the posts.</span>}
{read && newest > 0 && design === 'hybrid' && <span data-claude-text-id='say-hybrid-read'>Your read opened your stored feed and the star's newest posts, and merged the two. Posts by anyone else you follow are copied to your feed as they're written.</span>}
{posted && design === 'read' && <span data-claude-text-id='say-read-post'>One row, and no copies, however many followers the author has. The work waits for each reader.</span>}
{s.last === 'ada' && design !== 'read' && <span data-claude-text-id='say-ada'>Ada's post went into three feeds: her own, and one for each follower.</span>}
{s.last === 'star' && design === 'write' && <span data-claude-text-id='say-write-star'>Every follower got a copy, and so did the star. With 100,000 followers, that one post is 100,001 writes.</span>}
{s.last === 'star' && design === 'hybrid' && <span data-claude-text-id='say-hybrid-star'>The star has too many followers to copy for, so the post stays one row, and each reader fetches it.</span>}
</div>
</div>
</div>;
};
