const LINKS = 378621, NOTES = 2000;
const TAGS = { work: 80401, astronomy: 2343 };
const READS = { before: { work: { links: LINKS, notes: 50, ms: '97 ms' }, astronomy: { links: LINKS, notes: 1600, ms: '66 ms' } }, index: { work: { links: 80401, notes: 50, ms: '43–52 ms' }, astronomy: { links: 2343, notes: 1600, ms: '3–4 ms' } }, both: { work: { links: 0, notes: 50, ms: '0.5–0.7 ms' }, astronomy: { links: 2343, notes: NOTES, ms: '2–3 ms' } } };
const n = v => v.toLocaleString('en-US');
export default () => {
const [way, setWay] = useState('before');
const [tag, setTag] = useState('work');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const r = way === 'before' ? tag === 'work' ? READS.before.work : READS.before.astronomy : way === 'index' ? tag === 'work' ? READS.index.work : READS.index.astronomy : tag === 'work' ? READS.both.work : READS.both.astronomy;
const share = tag === 'work' ? TAGS.work : TAGS.astronomy, W = 712, lw = v => v / LINKS * W, nw = v => v / NOTES * W;
const strip = (y, fill) => <g><rect x='24' y={y} width={W} height='46' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/>{fill > 0 && <rect x='24' y={y} width={Math.max(3, fill)} height='46' rx={fill < 8 ? 1 : 6} fill={accent} fillOpacity='0.5'/>}</g>;
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
const about = r.notes === NOTES ? 'all 2,000' : `about ${n(r.notes)}`;
return <div>
<svg viewBox='0 0 760 288' role='img' aria-label='What Postgres reads to fill one page of 20 notes' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>What Postgres reads to fill one page of 20 notes</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Both strips are drawn to scale, each on its own. Blue is what gets read.</text>
<g data-claude-anchor='links'><text data-claude-text-id='links' x='24' y='88' fontWeight='600' fill={ink}>The tag links of every user: 378,621</text>{strip(98, lw(r.links))}<path d={`M24 152v6H${24 + Math.max(4, lw(share))}v-6`} fill='none' stroke={ink} strokeWidth='1.25'/><text x={Math.max(32, 32 + lw(share))} y='164' fontSize='12' fill={ink}>{`${tag}: ${n(share)} of them`}</text>
{r.links === 0 && <text data-claude-text-id='lookups' x='40' y='126' fill={ink}>not scanned: one lookup for each note walked below</text>}</g>
<g data-claude-anchor='notes'><text data-claude-text-id='notes' x='24' y='206' fontWeight='600' fill={ink}>This user's notes, newest first: 2,000</text>{strip(216, nw(r.notes))}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${r.links === 0 ? 'About 50 lookups' : `${n(r.links)} links`} and ${about} notes, in ${r.ms}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' aria-pressed={way === 'before'} style={btn(way === 'before')} onClick={() => setWay('before')}>Before</button><button type='button' aria-pressed={way === 'index'} style={btn(way === 'index')} onClick={() => setWay('index')}>With the index</button><button type='button' aria-pressed={way === 'both'} style={btn(way === 'both')} onClick={() => setWay('both')}>Index and rewrite</button>
<span style={{ marginLeft: 12 }}>Tag</span><button type='button' aria-pressed={tag === 'work'} style={btn(tag === 'work')} onClick={() => setTag('work')}>work</button><button type='button' aria-pressed={tag === 'astronomy'} style={btn(tag === 'astronomy')} onClick={() => setTag('astronomy')}>astronomy</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{way === 'before' && tag === 'work' && <span data-claude-text-id='say-bw'>It reads every link there is to collect the tag's, then walks the newest notes and stops when the page is full. Nearly all the work is in the top strip.</span>}
{way === 'before' && tag === 'astronomy' && <span data-claude-text-id='say-ba'>The same full read, for a tag that is on 1 note in 100. The walk in the lower strip goes further too, because matches are rare.</span>}
{way === 'index' && tag === 'work' && <span data-claude-text-id='say-iw'>The index jumps to the tag's own links. For a popular tag that's still 80,401 of them, collected for a page of 20.</span>}
{way === 'index' && tag === 'astronomy' && <span data-claude-text-id='say-ia'>The index jumps to the tag's own links, and there are few. The rare tag is fixed.</span>}
{way === 'both' && tag === 'work' && <span data-claude-text-id='say-rw'>Now Postgres can start from the notes instead. It checks each of the newest for the tag, and stops when it has enough.</span>}
{way === 'both' && tag === 'astronomy' && <span data-claude-text-id='say-ra'>For a rare tag it still starts from the tag's few links, and matches them with all of this user's notes in one go.</span>}
</div>
</div>
</div>;
};
