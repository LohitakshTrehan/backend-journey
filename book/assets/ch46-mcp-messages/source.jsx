const OLD = [{ out: true, key: true, say: 'initialize, id 0' }, { out: false, key: true, say: 'its revision and capabilities, id 0' }, { out: true, key: true, say: 'notifications/initialized, no id' }, { out: true, say: 'tools/list, id 1' }, { out: false, say: 'the tools, id 1' }, { out: true, say: 'tools/call search_notes, id 2' }, { out: false, say: 'the notes found, id 2' }];
const NEW = [null, null, null, { out: true, key: true, say: 'tools/list, id 1, _meta: 2026-07-28' }, { out: false, say: 'the tools, id 1' }, { out: true, key: true, say: 'tools/call, id 2, _meta: 2026-07-28' }, { out: false, say: 'the notes found, id 2' }];
export default () => {
const [era, setEra] = useState('old');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const Y = i => 122 + i * 29, list = era === 'old' ? OLD : NEW;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 364' role='img' aria-label='The host starts your server, and they talk in lines of JSON' fontSize='13'>
<defs><marker id='mcp-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker><marker id='mcp-key' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-chart-categorical-1)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The host starts your server, and they talk in lines of JSON</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Each solid arrow is one line. Blue is how the two agree on a revision of the protocol.</text>
<g data-claude-anchor='host'><rect x='24' y='72' width='224' height='268' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='host-name' x='38' y='96' fontWeight='600' fill={ink}>The host, such as an IDE</text>
<rect x='38' y='168' width='88' height='56' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='model-name' x='82' y='192' textAnchor='middle' fill={ink}>The model</text><text data-claude-text-id='model-body' x='82' y='210' textAnchor='middle' fontSize='12' fill={quiet}>picks a tool</text>
<path d='M126 196H150' stroke={quiet} strokeWidth='1.5' markerStart='url(#mcp-arrow)' markerEnd='url(#mcp-arrow)'/>
<rect x='152' y='108' width='84' height='224' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='client-name' x='194' y='192' textAnchor='middle' fill={ink}>The client</text><text data-claude-text-id='client-1' x='194' y='210' textAnchor='middle' fontSize='12' fill={quiet}>one for</text><text data-claude-text-id='client-2' x='194' y='225' textAnchor='middle' fontSize='12' fill={quiet}>each server</text></g>
<g data-claude-anchor='server'><rect x='524' y='72' width='212' height='268' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='server-name' x='540' y='96' fontWeight='600' fill={ink}>mcp/server.mjs</text><text data-claude-text-id='server-1' x='540' y='118' fontSize='12' fill={quiet}>the host's child process</text><text data-claude-text-id='server-2' x='540' y='192' fill={ink}>Acts for one user,</text><text data-claude-text-id='server-3' x='540' y='210' fill={ink}>on their notes in Postgres</text></g>
<g data-claude-anchor='messages'>{list.map((m, i) => m && <g key={`${era}${i}`}><text x='380' y={Y(i) - 6} textAnchor='middle' fontSize='12' fill={ink}>{m.say}</text><path d={m.out ? `M236 ${Y(i)}H522` : `M524 ${Y(i)}H238`} stroke={m.key ? accent : quiet} strokeWidth={m.key ? 2 : 1.5} markerEnd={m.key ? 'url(#mcp-key)' : 'url(#mcp-arrow)'}/></g>)}
{era === 'new' && <text data-claude-text-id='no-handshake' x='380' y='148' textAnchor='middle' fontSize='12' fill={quiet}>no handshake</text>}</g>
<g data-claude-anchor='stderr'><path d='M524 326H238' stroke={quiet} strokeWidth='1.5' strokeDasharray='4 4' markerEnd='url(#mcp-arrow)'/><text data-claude-text-id='stderr-label' x='380' y='320' textAnchor='middle' fontSize='12' fill={quiet}>stderr: its logs, never a message</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{era === 'old' ? '3 messages before the client can ask about tools' : 'No handshake: every request stands alone'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' aria-pressed={era === 'old'} style={btn(era === 'old')} onClick={() => setEra('old')}>2025 revisions</button>
<button type='button' aria-pressed={era === 'new'} style={btn(era === 'new')} onClick={() => setEra('new')}>2026-07-28</button>
</div>
<div aria-live='polite' style={{ minHeight: 63, marginTop: 12 }}>
{era === 'old' && <span data-claude-text-id='say-old'>The first three open a session, and the server remembers what they agreed until it ends. A notification has no id, so nothing answers it.</span>}
{era === 'new' && <span data-claude-text-id='say-new'>Each request names its revision and the client's capabilities, so the server has nothing to remember. A client that speaks both kinds should send server/discover first, to find out which kind of server it started.</span>}
</div>
</div>
</div>;
};
