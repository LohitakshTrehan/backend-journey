const WORDS = [{ w: 'seattle', n: 80 }, { w: 'see', n: 70 }, { w: 'sea', n: 50 }, { w: 'search', n: 50 }, { w: 'season', n: 10 }];
const PATH = ['', 's', 'se', 'sea', 'seas'];
const weights = more => WORDS.map(t => t.w === 'season' && more ? { w: t.w, n: t.n + 65 } : t);
const listAt = (prefix, more) => weights(more).filter(t => t.w.startsWith(prefix)).sort((a, b) => b.n - a.n || (a.w < b.w ? -1 : 1)).slice(0, 3);
const answer = (typed, more) => listAt(PATH.at(typed), more).map(t => t.w).join(', ');
const result = (typed, more) => typed === 0 ? `Nothing typed, and the root's list says ${answer(0, more)}: 1 list read` : `Typed "${PATH.at(typed)}" and got ${answer(typed, more)}: ${typed} ${typed === 1 ? 'step' : 'steps'}, 1 list read`;
export default () => {
const [typed, setTyped] = useState(3);
const [more, setMore] = useState(false);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)';
const X = i => 24 + i * 148, last = PATH.length - 1;
const stub = (x, w, from) => <g><path d={`M${from} 200L${x + w / 2} 230`} fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray='4 3'/><rect x={x} y='230' width={w} height='26' rx='8' fill='none' stroke={edge} strokeWidth='1.25' strokeDasharray='4 3'/></g>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 284' role='img' aria-label='Each letter leads to a list that is already sorted' fontSize='13'>
<defs><marker id='trie-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Each letter leads to a list that's already sorted</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each prefix has a node with its heaviest words, three at most. Blue border: the list that's read.</text>
<g data-claude-anchor='path'>{PATH.map((prefix, i) => { const read = i === typed, x = X(i); return <g key={prefix} opacity={i > typed ? 0.4 : 1}>
{i > 0 && <g><path d={`M${x - 26} 146H${x - 3}`} fill='none' stroke={line} strokeWidth='1.5' markerEnd='url(#trie-arrow)'/><text x={x - 15} y='137' textAnchor='middle' fontWeight='600' fill={ink}>{prefix.at(-1)}</text></g>}
<rect x={x} y='92' width='120' height='108' rx='8' fill={read ? accent : 'none'} fillOpacity='0.12' stroke={read ? accent : edge} strokeWidth={read ? 2 : 1.25}/>
<text x={x + 12} y='113' fontWeight='600' fill={i === 0 ? quiet : ink}>{i === 0 ? 'root' : prefix}</text><path d={`M${x} 122h120`} stroke={edge}/>
{listAt(prefix, more).map((t, j) => { const hot = more && t.w === 'season'; return <g key={t.w}>{hot && <rect x={x + 5} y={127 + j * 23} width='110' height='21' rx='5' fill={accent} fillOpacity='0.2'/>}<text x={x + 12} y={142 + j * 23} fontWeight={hot ? 600 : 400} fill={ink}>{t.w}</text><text x={x + 108} y={142 + j * 23} textAnchor='end' fontWeight={hot ? 600 : 400} fill={hot ? ink : quiet}>{t.n}</text></g>; })}
</g>; })}</g>
<g data-claude-anchor='other-nodes' fontSize='12'>{stub(X(2) + 32, 56, X(2) + 60)}{stub(X(3), 56, X(3) + 40)}{stub(X(3) + 64, 56, X(3) + 80)}{stub(X(4) + 32, 56, X(4) + 60)}
<text data-claude-text-id='others' x='24' y='247' fill={quiet}>other nodes: a suggestion here never visits them</text><text data-claude-text-id='see' x={X(2) + 60} y='247' textAnchor='middle' fill={quiet}>see</text><text data-claude-text-id='sear' x={X(3) + 28} y='247' textAnchor='middle' fill={quiet}>sear</text><text data-claude-text-id='seat' x={X(3) + 92} y='247' textAnchor='middle' fill={quiet}>seat</text><text data-claude-text-id='seaso' x={X(4) + 60} y='247' textAnchor='middle' fill={quiet}>seaso</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{result(typed, more)}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={typed === last} style={btn(typed === last)} onClick={() => setTyped(n => Math.min(last, n + 1))}>Type a letter</button>
<button type='button' disabled={typed === 0} style={btn(typed === 0)} onClick={() => setTyped(n => Math.max(0, n - 1))}>Delete a letter</button>
<button type='button' style={btn(false)} onClick={() => { if (more) setTyped(3); setMore(!more); }}>{more ? 'Start again' : '65 people search "season"'}</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{!more && <span data-claude-text-id='say-read'>A suggestion walks down one node per letter and copies the list it finds. It never looks through the words below.</span>}
{more && <span data-claude-text-id='say-add'>Now season weighs 75, not 10, and every list on its own path has changed: the five here, then seaso's and season's. It pushed sea off three lists, and search off one.</span>}
</div>
</div>
</div>;
};
