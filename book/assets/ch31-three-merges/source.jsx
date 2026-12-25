const CAT = [{ c: 'c', id: 'bo 1' }, { c: 'a', id: 'bo 2' }, { c: 't', id: 'bo 3' }], S = { c: 's', id: 'ann 7' };
const insertAt = (text, i) => i > text.length ? null : [...text.slice(0, i), S, ...text.slice(i)];
const removeAt = (text, i) => text.filter((_, k) => k !== i);
const insertAfter = (text, id) => text.flatMap(l => l.id === id ? [l, S] : [l]);
const hide = (text, id) => text.map(l => l.id === id ? { ...l, gone: true } : l);
const moved = (i, removed) => removed < i ? i - 1 : i;
const run = way => {
if (way === 'id') return { ann: insertAfter(CAT, 'bo 3'), bo: hide(CAT, 'bo 1'), annEnd: hide(insertAfter(CAT, 'bo 3'), 'bo 1'), boEnd: insertAfter(hide(CAT, 'bo 1'), 'bo 3'), annOp: 'insert s after (bo, 3)', boOp: 'delete (bo, 1)', told: 'insert s after (bo, 3)' };
const at = way === 'moved' ? moved(3, 0) : 3;
return { ann: insertAt(CAT, 3), bo: removeAt(CAT, 0), annEnd: removeAt(insertAt(CAT, 3), 0), boEnd: insertAt(removeAt(CAT, 0), at), annOp: 'insert s at 3', boOp: 'delete at 0', told: `insert s at ${at}` };
};
const read = text => text.filter(l => !l.gone).map(l => l.c).join('');
export default () => {
const [way, setWay] = useState('sent');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', page = 'var(--cds-surface-1)';
const r = run(way), byId = way === 'id';
const letters = (text, x, y, hot) => text.map((l, i) => { const on = hot && l.c === 's'; return <g key={l.id}><g opacity={l.gone ? 0.6 : 1}><rect x={x + i * 38} y={y} width='34' height='34' rx='6' fill={on ? accent : 'none'} fillOpacity='0.14' stroke={on ? accent : edge} strokeWidth={on ? 2 : 1.25} strokeDasharray={l.gone ? '4 4' : 'none'}/><text x={x + i * 38 + 17} y={y + 23} textAnchor='middle' fontSize='15' fontWeight='600' textDecoration={l.gone ? 'line-through' : 'none'} fill={ink}>{l.c}</text></g><text x={x + i * 38 + 17} y={y + 50} textAnchor='middle' fontSize='12' fill={quiet}>{byId ? l.id : i}</text></g>; });
const slot = (x, y, i, no) => <g><rect x={x + i * 38} y={y} width='34' height='34' rx='6' fill={no ? bad : 'none'} fillOpacity='0.12' stroke={no ? bad : edge} strokeWidth={no ? 2 : 1.25} strokeDasharray='4 4'/>{no && <text x={x + i * 38 + 17} y={y + 23} textAnchor='middle' fontSize='15' fontWeight='600' fill={ink}>s</text>}<text x={x + i * 38 + 17} y={y + 50} textAnchor='middle' fontSize='12' fill={quiet}>{i}</text></g>;
const go = d => <path d={d} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#edit-arrow)'/>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='Ann adds an s, Bo deletes the c: a position goes stale, an id doesn&apos;t' fontSize='13'>
<defs><marker id='edit-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Ann adds an s, Bo deletes the c: a position goes stale, an id doesn't</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Both edit "cat" at the same moment. Then each copy hears of the other's edit.</text>
<g data-claude-anchor='columns'><text data-claude-text-id='col-1' x='112' y='84' fill={quiet}>Both start with</text><text data-claude-text-id='col-2' x='262' y='84' fill={quiet}>After their own edit</text><text data-claude-text-id='col-3' x='584' y='84' fill={quiet}>After the other's edit</text></g>
<g data-claude-anchor='ann'><text data-claude-text-id='ann' x='24' y='123' fontWeight='600' fill={ink}>Ann's copy</text>{letters(CAT, 112, 101, false)}{letters(r.ann, 262, 101, false)}{letters(r.annEnd, 584, 101, false)}<text x='262' y='178' fill={ink}>{r.annOp}</text><text x='584' y='178' fill={ink}>{r.boOp}</text></g>
<g data-claude-anchor='bo'><text data-claude-text-id='bo' x='24' y='263' fontWeight='600' fill={ink}>Bo's copy</text>{letters(CAT, 112, 241, false)}{letters(r.bo, 262, 241, false)}{r.boEnd ? letters(r.boEnd, 584, 241, true) : <g>{letters(r.bo, 584, 241, false)}{slot(584, 241, 2, false)}{slot(584, 241, 3, true)}</g>}<text x='262' y='318' fill={ink}>{r.boOp}</text><text x='584' y='318' fontWeight='600' fill={ink}>{r.told}</text>{!r.boEnd && <text data-claude-text-id='past-end' x='584' y='336' fill={ink}>past the end of the text</text>}</g>
<g data-claude-anchor='edits-travel'>{go('M226 118H256')}{go('M226 258H256')}{way === 'moved' ? <g>{go('M416 118L469 163M525 213L576 256')}{go('M342 258L439 201M501 163L576 119')}</g> : <g>{go('M416 118L576 256')}{go(`M${266 + r.bo.length * 38} 258L576 120`)}</g>}</g>
{way === 'moved' && <g data-claude-anchor='server'><rect x='440' y='164' width='112' height='48' rx='8' fill={page} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='server' x='496' y='184' textAnchor='middle' fontWeight='600' fill={ink}>a server</text><text data-claude-text-id='server-2' x='496' y='202' textAnchor='middle' fontSize='12' fill={ink}>turns 3 into 2</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{r.boEnd ? (read(r.annEnd) === read(r.boEnd) ? `Both copies say ${read(r.boEnd)}` : 'The copies differ') : `Ann's copy says ${read(r.annEnd)}. Bo's has no position 3 to put the s in`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={way === 'sent'} style={btn(way === 'sent')} onClick={() => setWay('sent')}>As sent</button>
<button type='button' aria-pressed={way === 'moved'} style={btn(way === 'moved')} onClick={() => setWay('moved')}>Transformed</button>
<button type='button' aria-pressed={way === 'id'} style={btn(way === 'id')} onClick={() => setWay('id')}>By id</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{way === 'sent' && <span data-claude-text-id='say-sent'>Position 3 was the end of "cat", the text Ann saw. By the time her edit arrives, Bo's copy says "at", which ends at position 2.</span>}
{way === 'moved' && <span data-claude-text-id='say-moved'>Bo's delete took a letter out before position 3, so the server passes Ann's insert on as position 2. That is operational transformation.</span>}
{way === 'id' && <span data-claude-text-id='say-id'>Bo typed "cat", so its letters are (bo, 1) to (bo, 3), and they stay that way. The deleted c is kept, hidden: a tombstone. That is a CRDT.</span>}
</div>
</div>
</div>;
};
