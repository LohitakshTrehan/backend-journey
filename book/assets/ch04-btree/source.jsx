const PAGES = 8000, HIT = 4938, COLS = 160;
export default () => {
const [step, setStep] = useState(4);
const [index, setIndex] = useState(true);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', grid = 'var(--cds-chart-grid)', accent = 'var(--cds-chart-categorical-1)';
const X = 184, W = 552, cw = W / COLS, ch = 2.8, gy = 296, rows = PAGES / COLS;
const dim = n => ({ opacity: !index ? 0.25 : step >= n ? 1 : 0.3, transition: 'opacity 0.3s ease' });
const strip = y => <rect x={X} y={y} width={W} height='34' rx='6' fill='none' stroke={edge} strokeWidth='1.25'/>;
const cell = (x, y, w, on) => <rect x={x} y={y} width={w} height='34' rx='6' fill={on ? accent : 'none'} fillOpacity='0.16' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25}/>;
const zoom = (x1, x2, y) => <path d={`M${x1} ${y}L${X} ${y + 36}M${x2} ${y}L${X + W} ${y + 36}`} fill='none' stroke={edge} strokeWidth='1.25'/>;
const hx = X + (HIT % COLS) * cw, hy = gy + Math.floor(HIT / COLS) * ch;
const lines = Array.from({ length: COLS - 1 }, (_, i) => `M${X + (i + 1) * cw} ${gy}v${rows * ch}`).join('') + Array.from({ length: rows - 1 }, (_, i) => `M${X} ${gy + (i + 1) * ch}h${W}`).join('');
const btn = o => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 452' role='img' aria-label='An index finds one title in four page reads, instead of 8,000' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>An index finds one title in four page reads, instead of 8,000</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Looking for note 123456 among 200,000. Titles sort as text, so it comes before note 2.</text>
<g data-claude-anchor='root-page' style={dim(1)}>{strip(76)}{cell(X, 76, 138, index && step >= 1)}<path d={`M${X + 276} 76v34M${X + 414} 76v34`} fill='none' stroke={edge} strokeWidth='1.25'/>
<text data-claude-text-id='root' x='24' y='90' fontWeight='600' fill={ink}>1 · The root page</text><text data-claude-text-id='root-has' x='24' y='107' fontSize='12' fill={quiet}>4 ranges of titles</text>
<text data-claude-text-id='r1' x={X + 69} y='97' textAnchor='middle' fontSize='12' fill={ink}>up to note 147683</text><text data-claude-text-id='r2' x={X + 207} y='97' textAnchor='middle' fontSize='12' fill={quiet}>from 147684</text><text data-claude-text-id='r3' x={X + 345} y='97' textAnchor='middle' fontSize='12' fill={quiet}>from 195369</text><text data-claude-text-id='r4' x={X + 483} y='97' textAnchor='middle' fontSize='12' fill={quiet}>from 63057</text></g>
<g data-claude-anchor='inner-page' style={dim(2)}>{zoom(X, X + 138, 111)}{strip(148)}{cell(X + 186, 148, 180, index && step >= 2)}
<text data-claude-text-id='inner' x='24' y='162' fontWeight='600' fill={ink}>2 · An inner page</text><text data-claude-text-id='inner-has' x='24' y='179' fontSize='12' fill={quiet}>1 of 4, with 203 ranges</text>
<text data-claude-text-id='i1' x={X + 93} y='169' textAnchor='middle' fontSize='12' fill={quiet}>99 ranges before it</text><text data-claude-text-id='i2' x={X + 276} y='169' textAnchor='middle' fontSize='12' fill={ink}>note 123253 to 123488</text><text data-claude-text-id='i3' x={X + 459} y='169' textAnchor='middle' fontSize='12' fill={quiet}>103 after it</text></g>
<g data-claude-anchor='leaf-page' style={dim(3)}>{zoom(X + 186, X + 366, 183)}{strip(220)}{cell(X + 186, 220, 180, index && step >= 3)}
<text data-claude-text-id='leaf' x='24' y='234' fontWeight='600' fill={ink}>3 · A leaf page</text><text data-claude-text-id='leaf-has' x='24' y='251' fontSize='12' fill={quiet}>1 of 767, with 261 titles</text>
<text data-claude-text-id='l1' x={X + 93} y='241' textAnchor='middle' fontSize='12' fill={quiet}>225 titles before it</text><text data-claude-text-id='l2' x={X + 276} y='241' textAnchor='middle' fontSize='12' fill={ink}>note 123456: page 4938</text><text data-claude-text-id='l3' x={X + 459} y='241' textAnchor='middle' fontSize='12' fill={quiet}>35 after it</text></g>
<g data-claude-anchor='table-pages'>
<text data-claude-text-id='table' x='24' y='310' fontWeight='600' fill={ink}>4 · The table</text><text data-claude-text-id='table-has-1' x='24' y='327' fontSize='12' fill={quiet}>8,000 pages of notes,</text><text data-claude-text-id='table-has-2' x='24' y='343' fontSize='12' fill={quiet}>a square for each</text>
<rect x={X} y={gy} width={W} height={rows * ch} fill={index ? 'none' : accent} fillOpacity='0.55' stroke={edge} strokeWidth='1.25'/>
<path d={lines} fill='none' stroke={grid} strokeWidth='0.7'/>
{index && step >= 4 && <g><path d={`M${X + 276} 255V${hy - 9}`} fill='none' stroke={accent} strokeWidth='1.5'/><rect x={hx} y={hy} width={cw} height={ch} fill={accent}/><rect x={hx - 6} y={hy - 6} width={cw + 12} height={ch + 12} rx='5' fill='none' stroke={accent} strokeWidth='2'/><path d={`M${X + 276} ${hy - 9}H${hx + cw / 2}V${hy - 6}`} fill='none' stroke={accent} strokeWidth='1.5'/></g>}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Pages read: ${index ? step : PAGES.toLocaleString('en-US')}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn(false), opacity: !index || step === 0 ? 0.45 : 1 }} disabled={!index || step === 0} onClick={() => setStep(s => Math.max(0, s - 1))}>Back</button>
<button type='button' style={{ ...btn(false), opacity: !index || step === 4 ? 0.45 : 1 }} disabled={!index || step === 4} onClick={() => setStep(s => Math.min(4, s + 1))}>Next</button>
<button type='button' aria-pressed={index} style={{ ...btn(index), marginLeft: 12 }} onClick={() => setIndex(true)}>With the index</button>
<button type='button' aria-pressed={!index} style={btn(!index)} onClick={() => setIndex(false)}>Without it</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!index && <span data-claude-text-id='say-no'>Nothing says where the title is, so Postgres reads every page and checks every row.</span>}
{index && step === 0 && <span data-claude-text-id='say-0'>Press Next to read the first page.</span>}
{index && step === 1 && <span data-claude-text-id='say-1'>The root says which page to read next: note 123456 sorts before note 147684, so it's in the first range.</span>}
{index && step === 2 && <span data-claude-text-id='say-2'>This page splits that range into 203 smaller ones. The title falls in the 100th.</span>}
{index && step === 3 && <span data-claude-text-id='say-3'>A leaf page holds the titles themselves, in order. Beside each is where its row is: page 4938 of the table.</span>}
{index && step === 4 && <span data-claude-text-id='say-4'>One more read fetches the row. Each level is wide, so three of them cover 200,000 titles.</span>}
</div>
</div>
</div>;
};
