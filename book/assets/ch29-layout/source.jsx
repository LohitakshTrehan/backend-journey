const EPOCH = Date.UTC(2026, 0, 1), PER_MS = BigInt(4194304);
const pack = p => BigInt(p.ms) * PER_MS + BigInt(p.worker * 4096 + p.seq);
const made = (s, p) => ({ used: { ...s.used, [`w${p.worker}`]: p.seq }, list: [...s.list, p] });
const seqOf = (s, worker) => worker === 174 ? s.used.w174 : s.used.w175;
const start = () => ({ used: { w174: 1, w175: -1 }, list: [{ ms: 30323551958, worker: 174, seq: 0 }, { ms: 30323551959, worker: 174, seq: 0 }, { ms: 30323551959, worker: 174, seq: 1 }] });
const nextId = s => { const p = s.list.at(-1); return made(s, { ...p, seq: p.seq + 1 }); };
const later = s => { const p = s.list.at(-1); return made({ ...s, used: { w174: -1, w175: -1 } }, { ...p, ms: p.ms + 1, seq: 0 }); };
const other = s => { const p = s.list.at(-1), worker = 349 - p.worker; return made(s, { ...p, worker, seq: seqOf(s, worker) + 1 }); };
const read = id => String(JSON.parse(String(id)));
const gap = (a, b) => { const d = Number(pack(b) - pack(a)); return `${d < 0 ? '\u2212' : '+'}${Math.abs(d).toLocaleString('en-US')}`; };
export default () => {
const [s, setS] = useState(start);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)';
const now = s.list.at(-1), prev = s.list.at(-2), id = pack(now), how = now.ms !== prev.ms ? 'time' : now.worker !== prev.worker ? 'worker' : 'next';
const field = (x, w, moved) => <rect x={x} y='72' width={w} height='48' fill={moved ? accent : 'none'} fillOpacity='0.14' stroke={moved ? accent : edge} strokeWidth={moved ? 2 : 1.25}/>;
const fields = [[35.1, 456.1, now.ms !== prev.ms], [491.2, 111.3, now.worker !== prev.worker], [602.5, 133.5, now.seq !== prev.seq]].sort((a, b) => Number(a.at(2)) - Number(b.at(2)));
const shown = s.list.slice(-3), past = s.list.length - 3, clash = new Set(shown.map(p => read(pack(p)))).size < 3;
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 270' role='img' aria-label='A Snowflake ID: 41 bits of time, 10 of worker, 12 of sequence' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A Snowflake ID: 41 bits of time, 10 of worker, 12 of sequence</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Blue: what changed last. The time is at the front, so a later millisecond always makes a bigger number.</text>
<g data-claude-anchor='fields'><rect x='24' y='72' width='11.1' height='48' fill={tint} stroke={edge} strokeWidth='1.25'/>{fields.map(f => <g key={f.at(0)}>{field(f.at(0), f.at(1), f.at(2))}</g>)}</g>
<g data-claude-anchor='time'><text data-claude-text-id='time-name' x='263.1' y='93' textAnchor='middle' fontWeight='600' fill={ink}>time: 41 bits</text><text data-claude-text-id='time-what' x='263.1' y='110' textAnchor='middle' fontSize='12' fill={quiet}>milliseconds since 2026-01-01, until 2095</text><text x='263.1' y='140' textAnchor='middle' fill={ink}>{`${now.ms.toLocaleString('en-US')} ms: ${new Date(EPOCH + now.ms).toISOString().replace('T', ' ').replace('Z', ' UTC')}`}</text></g>
<g data-claude-anchor='worker'><text data-claude-text-id='worker-name' x='546.9' y='93' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>worker: 10 bits</text><text data-claude-text-id='worker-what' x='546.9' y='110' textAnchor='middle' fontSize='12' fill={quiet}>0 to 1,023</text><text x='546.9' y='140' textAnchor='middle' fill={ink}>{now.worker}</text></g>
<g data-claude-anchor='sequence'><text data-claude-text-id='seq-name' x='669.2' y='93' textAnchor='middle' fontSize='12' fontWeight='600' fill={ink}>sequence: 12 bits</text><text data-claude-text-id='seq-what' x='669.2' y='110' textAnchor='middle' fontSize='12' fill={quiet}>0 to 4,095</text><text x='669.2' y='140' textAnchor='middle' fill={ink}>{now.seq}</text></g>
<text data-claude-text-id='sign-value' x='29.6' y='140' textAnchor='middle' fontSize='12' fill={quiet}>0</text>
<g data-claude-anchor='made'><text data-claude-text-id='list' x='24' y='178' fill={quiet}>The last three IDs, in the order they were made</text><text data-claude-text-id='list-gap' x='491.2' y='178' textAnchor='end' fill={quiet}>change</text><text data-claude-text-id='list-parsed' x='736' y='178' textAnchor='end' fill={quiet}>JSON.parse in a browser gives</text>{shown.map((p, i) => <g key={String(pack(p))}><text x='24' y={202 + i * 22} fontWeight={i === shown.length - 1 ? 600 : 400} fill={ink}>{String(pack(p))}</text><text x='200' y={202 + i * 22} fill={quiet}>{`${new Date(EPOCH + p.ms).toISOString().slice(17, 23)} s, worker ${p.worker}, sequence ${p.seq}`}</text><text x='736' y={202 + i * 22} textAnchor='end' fontWeight={i === 2 ? 600 : 400} fill={ink}>{read(pack(p))}</text>{past + i > 0 && <text x='491.2' y={202 + i * 22} textAnchor='end' fontWeight={i === shown.length - 1 ? 600 : 400} fill={ink}>{gap(s.list.at(past + i - 1), p)}</text>}</g>)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`The ID: ${id}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={now.seq === 4095} style={{ ...btn, opacity: now.seq === 4095 ? 0.45 : 1 }} onClick={() => setS(nextId)}>Next ID</button>
<button type='button' style={btn} onClick={() => setS(later)}>1 ms later</button>
<button type='button' style={btn} onClick={() => setS(other)}>{`Worker ${349 - now.worker}`}</button>
<button type='button' disabled={s.list.length === 3} style={{ ...btn, opacity: s.list.length === 3 ? 0.45 : 1 }} onClick={() => setS(start())}>Start again</button>
</div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{how === 'next' && <span data-claude-text-id='say-next'>The same worker, in the same millisecond: the sequence counts up, and the ID grows by 1.</span>}
{how === 'time' && <span data-claude-text-id='say-time'>One millisecond moves the number by about 4.2 million, even though the sequence starts again at 0.</span>}
{how === 'worker' && <span data-claude-text-id='say-worker'>Another worker, in the same millisecond. There the worker decides which ID is bigger, not who came first.</span>}
{clash && <span data-claude-text-id='say-clash'> In the browser, different IDs in this list become one number.</span>}
</div>
</div>
</div>;
};
