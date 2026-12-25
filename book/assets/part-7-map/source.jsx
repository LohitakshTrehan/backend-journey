const FIRST = 56, LAST = 61;
const isBlue = (ch, row, threads) => ch < 58 || ch === row || (ch === 58 && threads);
export default () => {
const [ch, setCh] = useState(58);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const badge = (x, y, n) => <g><circle cx={x} cy={y} r='11' fill={n === ch ? accent : page} stroke={n === ch ? accent : edge} strokeWidth='1.25'/><text x={x} y={y + 4} textAnchor='middle' fontSize='12' fontWeight='600' fill={n === ch ? page : ink}>{n}</text></g>;
const box = (x, y, w, h, on) => <g><rect x={x} y={y} width={w} height={h} rx='8' fill={page} stroke={edge} strokeWidth='1.25'/>{on && <rect x={x} y={y} width={w} height={h} rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/>}</g>;
const build = (k, y, row, threads) => box(312 + k * 138, y, 128, 52, isBlue(ch, row, threads));
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 392' role='img' aria-label='Three chapters of parts, then nine builds against a timer' fontSize='13'>
<defs><marker id='p7-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Three chapters of parts, then nine builds against a timer</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue is the chapter picked below, and the builds it's for.</text>
<rect x='264' y='70' width='472' height='300' rx='10' fill={tint}/>
<path d='M208 124H236V316H208' fill='none' stroke={quiet} strokeWidth='1.5'/><path d='M208 220H262' fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#p7-arrow)'/>
<g data-claude-anchor='solid'>{box(24, 88, 184, 72, ch === 56)}{badge(48, 112, 56)}<text data-claude-text-id='solid' x='68' y='116' fontWeight='600' fill={ink}>Small classes</text><text data-claude-text-id='solid-2' x='40' y='144' fontSize='12' fill={ink}>one rule each, in Java</text></g>
<g data-claude-anchor='patterns'>{box(24, 184, 184, 72, ch === 57)}{badge(48, 208, 57)}<text data-claude-text-id='patterns' x='68' y='212' fontWeight='600' fill={ink}>Patterns</text><text data-claude-text-id='patterns-2' x='40' y='240' fontSize='12' fill={ink}>and what each one costs</text></g>
<g data-claude-anchor='threads'>{box(24, 280, 184, 72, ch === 58)}{badge(48, 304, 58)}<text data-claude-text-id='threads' x='68' y='308' fontWeight='600' fill={ink}>Threads</text><text data-claude-text-id='threads-2' x='40' y='336' fontSize='12' fill={ink}>that share memory</text></g>
<g data-claude-anchor='state-machines'>{badge(288, 110, 59)}{build(0, 84, 59, false)}{build(1, 84, 59, false)}<text data-claude-text-id='elevator' x='324' y='115' fontWeight='600' fill={ink}>Elevator</text><text data-claude-text-id='vending' x='460' y='115' fontWeight='600' fill={ink}>Vending machine</text></g>
<g data-claude-anchor='bookings'>{badge(288, 180, 60)}{build(0, 154, 60, false)}{build(1, 154, 60, true)}{build(2, 154, 60, false)}<text data-claude-text-id='parking' x='324' y='185' fontWeight='600' fill={ink}>Parking lot</text><text data-claude-text-id='booking' x='462' y='176' fontWeight='600' fill={ink}>Movie booking</text><text data-claude-text-id='booking-2' x='462' y='194' fontSize='12' fill={ink}>as in Chapter 33</text><text data-claude-text-id='splitwise' x='600' y='176' fontWeight='600' fill={ink}>Splitwise</text><text data-claude-text-id='splitwise-2' x='600' y='194' fontSize='12' fill={ink}>as in Chapter 34</text></g>
<g data-claude-anchor='infrastructure'>{badge(288, 250, 61)}{build(0, 224, 61, true)}{build(1, 224, 61, true)}{build(2, 224, 61, true)}{build(0, 284, 61, true)}<text data-claude-text-id='limiter' x='324' y='246' fontWeight='600' fill={ink}>Rate limiter</text><text data-claude-text-id='limiter-2' x='324' y='264' fontSize='12' fill={ink}>as in Chapter 27</text><text data-claude-text-id='logger' x='462' y='255' fontWeight='600' fill={ink}>Logger</text><text data-claude-text-id='pubsub' x='600' y='246' fontWeight='600' fill={ink}>Pub-sub</text><text data-claude-text-id='pubsub-2' x='600' y='264' fontSize='12' fill={ink}>see 26 and 32</text><text data-claude-text-id='scheduler' x='324' y='315' fontWeight='600' fill={ink}>Scheduler</text></g>
<g data-claude-anchor='mock'>{box(450, 284, 266, 52, ch === 61)}<text data-claude-text-id='mock' x='462' y='306' fontWeight='600' fill={ink}>A mock interview</text><text data-claude-text-id='mock-2' x='462' y='324' fontSize='12' fill={ink}>on a problem you haven't seen</text></g>
<text data-claude-text-id='times' x='312' y='358' fontSize='12' fill={quiet}>Each build: 90 minutes, then 30 for a twist</text>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
{ch === 56 && <span data-claude-text-id='is-56'>56. Java, and one small class for each rule</span>}{ch === 57 && <span data-claude-text-id='is-57'>57. Named ways to arrange those classes</span>}{ch === 58 && <span data-claude-text-id='is-58'>58. Five of the nine builds must work with many threads at once</span>}{ch === 59 && <span data-claude-text-id='is-59'>59. Two machines whose next move depends on their state</span>}{ch === 60 && <span data-claude-text-id='is-60'>60. A parking lot, cinema seats and shared bills</span>}{ch === 61 && <span data-claude-text-id='is-61'>61. The small classes that every service leans on</span>}</div>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={btn(ch === FIRST)} disabled={ch === FIRST} onClick={() => setCh(n => Math.max(FIRST, n - 1))}>Back</button>
<button type='button' style={btn(ch === LAST)} disabled={ch === LAST} onClick={() => setCh(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{ch === 56 && <span data-claude-text-id='say-56'>Every build ends with a twist, one more thing the interviewer wants. When each rule has a class of its own, the twist can be mostly new code.</span>}
{ch === 57 && <span data-claude-text-id='say-57'>Any build may call for one of these patterns, or for none. Choosing is part of the exercise, so the map doesn't say.</span>}
{ch === 58 && <span data-claude-text-id='say-58'>Chapter 58 teaches the locks and queues that keep them right, and how to test them. The other four are used by one thread.</span>}
{ch === 59 && <span data-claude-text-id='say-59'>Nothing here runs on threads, so you can get used to the format first: a short spec, a timer and a twist.</span>}
{ch === 60 && <span data-claude-text-id='say-60'>Chapter 33 let Postgres decide who gets a seat. Here the lock is yours. Splitwise keeps Chapter 34's rule: whole cents, and none lost.</span>}
{ch === 61 && <span data-claude-text-id='say-61'>Chapter 27's limiter ran in Redis, and Chapter 26's events crossed the network. Here both live inside one process, shared by its threads.</span>}
</div>
</div>
</div>;
};
