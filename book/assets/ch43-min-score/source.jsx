const ASKED = [{ q: 'a safe POST', s: 0.898, ok: true }, { q: 'two rate limits', s: 0.8176, ok: true }, { q: 'a fencing token', s: 0.717, ok: true }, { q: 'ef_search', s: 0.585, ok: true }, { q: 'the outbox', s: 0.5304, ok: true }, { q: 'a browser leaves', s: 0.35, ok: true }, { q: 'whole cents', s: 0.339, ok: true }, { q: 'two doctors', s: 0.1702, ok: true }, { q: 'geography', s: 0.0391, ok: false }, { q: 'football', s: 0.0365, ok: false }, { q: 'baking', s: 0.0163, ok: false }];
const NOTCHES = [0.01, 0.02, 0.04, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8, 0.9];
const passes = (a, min) => a.s >= min;
const count = min => ({ right: ASKED.filter(a => !a.ok && !passes(a, min)).length, wrong: ASKED.filter(a => a.ok && !passes(a, min)).length });
const X = s => 164 + (Math.log10(s) + 2) * 208;
export default () => {
const [i, setI] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const min = NOTCHES.at(i), n = count(min), Y = k => 112 + k * 22 + (k > 7 ? 38 : 0);
const row = (a, k) => { const pass = passes(a, min), wrong = pass !== a.ok, tone = wrong ? bad : accent; return <g key={a.q}><text x='24' y={Y(k) + 4} fill={ink}>{a.q}</text><circle cx={X(a.s)} cy={Y(k)} r='6' fill={a.ok ? tone : page} stroke={tone} strokeWidth='2'/><text x='628' y={Y(k) + 4} textAnchor='end' fontSize='12' fill={ink}>{a.s.toFixed(a.s < 0.1 ? 4 : 3)}</text><text x='736' y={Y(k) + 4} textAnchor='end' fontSize='12' fontWeight={wrong ? 600 : 400} fill={wrong ? bad : quiet}>{wrong ? pass ? 'wrongly let in' : 'wrongly refused' : pass ? 'let in' : 'refused'}</text></g>; };
return <div>
<svg viewBox='0 0 760 422' role='img' aria-label='Too low lets in what the book cannot answer; too high refuses what it can' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Too low lets in what the book can't answer; too high refuses what it can</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A dot is a question's best passage score, on a log scale. In the grey, below minScore, it's refused.</text>
<g data-claude-anchor='threshold'><rect x='154' y='78' width={X(min) - 154} height='302' fill={tint}/><path d={`M${X(min)} 78V380`} stroke={ink} strokeWidth='1.5'/><text x={X(min)} y='72' textAnchor='middle' fontWeight='600' fill={ink}>{`minScore ${min}`}</text></g>
<text data-claude-text-id='can' x='24' y='92' fontWeight='600' fill={ink}>The book answers</text><text data-claude-text-id='cannot' x='24' y='306' fontWeight='600' fill={ink}>It can't</text>
<g data-claude-anchor='questions'>{ASKED.map(row)}</g>
<g data-claude-anchor='scale'><path d='M154 380H588' stroke={edge} strokeWidth='1.25'/>{[0.01, 0.03, 0.1, 0.3, 1].map(t => <text key={t} x={X(t)} y='398' textAnchor='middle' fontSize='12' fill={quiet}>{t}</text>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`minScore ${min} refuses ${n.right} of the 3 it should, and ${n.wrong} of the 8 it shouldn't`}</div>
<label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px', fontSize: 13, whiteSpace: 'nowrap' }}>{`minScore: ${min}`}<input type='range' min='0' max={NOTCHES.length - 1} step='1' value={i} onChange={e => setI(Number(e.target.value))} style={{ width: 260 }}/></label>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{n.right === 3 && n.wrong === 0 && <span data-claude-text-id='say-between'>On these eleven questions, any value from 0.04 to 0.17 separates the two groups. The lab's default, 0.1, is in between.</span>}
{n.right < 3 && <span data-claude-text-id='say-low'>A question the book can't answer now reaches the model, and only the system prompt's rule is left to stop a guess.</span>}
{n.wrong > 0 && <span data-claude-text-id='say-high'>A wrongly refused question gets no answer, although the book has one: the model is never asked.</span>}
</div>
</div>
</div>;
};
