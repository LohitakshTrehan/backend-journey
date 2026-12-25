const SIZE = 3;
const first = () => { const list = [7, 6, 5, 4, 3, 2, 1], page = list.slice(0, SIZE); return { list, loaded: list.length, offset: [page], cursor: [page] }; };
const add = s => ({ ...s, list: [s.list.at(0) + 1, ...s.list] });
const next = s => { const seen = s.cursor.flat().at(-1); return { ...s, loaded: s.list.length, offset: [...s.offset, s.list.slice(s.offset.length * SIZE, (s.offset.length + 1) * SIZE)], cursor: [...s.cursor, s.list.filter(n => n < seen).slice(0, SIZE)] }; };
const twice = pages => { const all = pages.flat(); return [...new Set(all.filter((n, i) => all.indexOf(n) !== i))]; };
export default () => {
const [s, setS] = useState(() => next(add(first())));
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const X = i => 24 + i * 71.6, again = twice(s.offset), done = s.cursor.flat().includes(1) && s.offset.flat().includes(1);
const on = (pages, n) => pages.map((p, k) => p.includes(n) ? k + 1 : 0).filter(k => k > 0);
const row = (pages, y) => s.list.map((n, i) => { const k = on(pages, n), rep = k.length > 1, cur = k.includes(pages.length); return <g key={n}><rect x={X(i)} y={y} width='64' height='44' rx='8' fill={rep ? bad : cur ? accent : k.length > 0 ? tint : 'none'} fillOpacity={rep || cur ? 0.14 : 1} stroke={rep ? bad : cur ? accent : edge} strokeWidth={rep || cur ? 2 : 1.25}/><text x={X(i) + 32} y={y + 27} textAnchor='middle' fontWeight='600' fill={k.length > 0 ? ink : quiet}>{`n${n}`}</text><text x={X(i) + 32} y={y + 62} textAnchor='middle' fontSize='12' fontWeight={rep ? 600 : 400} fill={k.length > 0 ? ink : quiet}>{rep ? 'again' : k.length > 0 ? `page ${k.at(0)}` : n > 7 ? 'new' : ''}</text></g>; });
const skip = (s.offset.length - 1) * SIZE, last = s.cursor.length > 1 ? s.cursor.slice(0, -1).flat().at(-1) : 0, li = s.list.indexOf(last), grew = s.list.length > s.loaded;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 318' role='img' aria-label='An offset counts from the top, and the top moves' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>An offset counts from the top, and the top moves</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>One list of notes, newest first, read three at a time in two ways. The page loaded last is blue, and a repeat is red.</text>
<g data-claude-anchor='offset-list'><text data-claude-text-id='offset' x='24' y='88' fontWeight='600' fill={ink}>Offset</text><text x='78' y='88' fill={ink}>{grew ? `skip ${skip}, take ${SIZE}: sent before the list grew` : `skip ${skip}, take ${SIZE}`}</text>
{skip > 0 && !grew && <path d={`M${X(0)} 110v-8H${X(skip) - 7.6}v8`} fill='none' stroke={ink} strokeWidth='1.5'/>}{row(s.offset, 118)}</g>
<g data-claude-anchor='cursor-list'><text data-claude-text-id='cursor' x='24' y='214' fontWeight='600' fill={ink}>Cursor</text><text x='78' y='214' fill={ink}>{last > 1 ? `${SIZE} after n${last}, wherever it is now` : last === 1 ? 'n1 was the last note, so there is no next page' : `the first ${SIZE}`}</text>
{last > 0 && <path d={`M${X(li) + 67.8} 230V292`} fill='none' stroke={ink} strokeWidth='1.5'/>}{row(s.cursor, 238)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Shown twice: ${again.length > 0 ? again.map(n => `n${n}`).join(', ') : 'nothing'} with the offset, ${twice(s.cursor).length > 0 ? 'some' : 'nothing'} with the cursor`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={s.list.length > 9} style={btn(s.list.length > 9)} onClick={() => setS(add)}>Someone adds a note</button>
<button type='button' disabled={done} style={btn(done)} onClick={() => setS(next)}>Load the next page</button>
<button type='button' style={btn(false)} onClick={() => setS(first())}>Start again, on page 1</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{again.length > 0 && <span data-claude-text-id='say-again'>Each new note pushes every other one down a place. Skipping the same number of rows then lands on one you've seen.</span>}
{again.length === 0 && done && <span data-claude-text-id='say-done'>Nothing was added between pages, so both agree. Start again, and add a note before page 2.</span>}
{again.length === 0 && !done && !grew && <span data-claude-text-id='say-none'>Add a note before you load the next page.</span>}
{again.length === 0 && !done && grew && <span data-claude-text-id='say-grew'>The list has grown since your last page. Now load the next one, and watch the offset's row.</span>}
</div>
</div>
</div>;
};
