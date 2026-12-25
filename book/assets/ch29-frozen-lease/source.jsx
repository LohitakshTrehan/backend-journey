const TRUSTS = 8, EXPIRES = 10, EVERY = 10 / 3, END = 15;
const wake = frozen => { const zone = frozen < TRUSTS ? 'valid' : frozen < EXPIRES ? 'late' : 'gone'; return { zone, asks: Math.max(frozen, EVERY), renewed: zone === 'gone' ? null : Math.max(frozen, EVERY) }; };
export default () => {
const [frozen, setFrozen] = useState(12);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)', tint = 'var(--cds-chart-reference-tint)';
const w = wake(frozen), gone = w.zone === 'gone', X = t => 120 + t * 40, moved = m => !gone && w.renewed < m;
const say = { valid: 'the lease still holds, so it carries on', late: 'no IDs until it has renewed', gone: 'the key is gone, so it logs the loss and exits' };
return <div>
<svg viewBox='0 0 760 262' role='img' aria-label='The process stops trusting its worker ID before Redis gives it away' fontSize='13'>
<defs><marker id='freeze-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The process stops trusting its worker ID before Redis gives it away</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Renewed at 0 s, for 10 s. The process counts on only 8 of them, and freezes right after 0 s.</text>
<g data-claude-anchor='redis'><text data-claude-text-id='redis' x='24' y='131' fontWeight='600' fill={ink}>Redis</text><rect x={X(0)} y='108' width={X(gone ? EXPIRES : END) - X(0)} height='36' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='ours' x={X(0) + 14} y='131' fill={ink}>worker 365 is ours</text>{gone && <g><rect x={X(EXPIRES)} y='108' width={X(END) - X(EXPIRES)} height='36' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='free' x={X(12.5)} y='131' textAnchor='middle' fill={ink}>free for another process</text></g>}</g>
<g data-claude-anchor='process'><text data-claude-text-id='process' x='24' y='195' fontWeight='600' fill={ink}>The process</text>{frozen > 0 && <rect x={X(0)} y='172' width={X(frozen) - X(0)} height='36' rx='8' fill={tint} stroke={edge} strokeWidth='1.25'/>}{frozen > 1 && <text data-claude-text-id='frozen' x={X(0) + 14} y='195' fill={ink}>frozen</text>}{!gone && <g><rect x={X(frozen)} y='172' width={X(END) - X(frozen)} height='36' rx='8' fill={accent} fillOpacity='0.14' stroke={accent} strokeWidth='2'/><text x={X(frozen) + 14} y='195' fontWeight='600' fill={ink}>{w.zone === 'late' ? 'renews first, then makes IDs' : 'makes IDs'}</text></g>}{gone && <g><rect x={X(frozen) + 1} y='170' width='4' height='40' rx='2' fill={bad}/><text data-claude-text-id='exits' x={X(frozen) + 12} y='195' fontWeight='600' fill={ink}>exits</text></g>}</g>
<g data-claude-anchor='deadlines'><g opacity={moved(TRUSTS) ? 0.35 : 1}><path d={`M${X(TRUSTS)} ${frozen < TRUSTS ? 212 : 166}V222`} stroke={ink} strokeWidth='1.5' strokeDasharray='4 4'/><text data-claude-text-id='trusts' x={X(TRUSTS)} y='238' textAnchor='middle' fill={ink}>8 s: the process stops trusting it</text></g><g opacity={moved(EXPIRES) ? 0.35 : 1}><path d={`M${X(EXPIRES)} 92V${gone ? 150 : 104}`} stroke={ink} strokeWidth='1.5' strokeDasharray='4 4'/><text data-claude-text-id='expires' x={X(EXPIRES)} y='84' textAnchor='middle' fill={ink}>10 s: the key expires</text></g></g>
<g data-claude-anchor='renewal'><path d={`M${X(w.asks)} 172V146`} fill='none' stroke={quiet} strokeWidth='1.5' markerEnd='url(#freeze-arrow)'/><text x={X(w.asks) + (frozen > 12 ? -7 : 7)} y='162' textAnchor={frozen > 12 ? 'end' : 'start'} fontSize='12' fill={ink}>{gone ? 'too late' : 'renews'}</text></g>
<g data-claude-anchor='time' fontSize='12'><text data-claude-text-id='t0' x={X(0)} y='228' fill={quiet}>0 s</text><text data-claude-text-id='t15' x={X(END)} y='228' textAnchor='end' fill={quiet}>15 s</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`Frozen for ${frozen} s: ${w.zone === 'valid' ? say.valid : w.zone === 'late' ? say.late : say.gone}`}</div>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 13, whiteSpace: 'nowrap' }}>{`Frozen for: ${frozen} s`}<input type='range' min='0' max='14' step='1' value={frozen} onChange={e => setFrozen(Number(e.target.value))} style={{ width: 220 }}/></label>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{w.zone === 'valid' && <span data-claude-text-id='say-valid'>Neither deadline has passed, so its number is still safe to use. Its next renewal, due every 3.3 seconds, starts both of them again.</span>}
{w.zone === 'late' && <span data-claude-text-id='say-late'>The key is still there, but the process can't tell that by its own clock. It answers every request for an ID with an error until Redis has renewed the key, and then both deadlines start again.</span>}
{gone && <span data-claude-text-id='say-gone'>Another process may hold the number by now. The check before every ID refuses from 8 s on, so this one can't make an ID with it.</span>}
</div>
</div>
</div>;
};
