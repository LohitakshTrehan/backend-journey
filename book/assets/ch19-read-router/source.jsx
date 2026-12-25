const A = 0x100, N = 0x140, OLD = 0xC0;
const NAMES = ['replica2', 'replica1', 'primary'];
const STEPS = [[OLD, OLD, A], [OLD, A, A], [OLD, N, N], [A, N, N]];
const lsn = n => `0/${n.toString(16).toUpperCase()}`;
const has = n => n >= N ? 'A and N' : n >= A ? 'A' : 'no A yet';
const needOf = (rule, wrote, seen) => rule === 'any' ? 0 : rule === 'write' ? wrote : Math.max(wrote, seen);
const choose = (need, at) => { const i = at.slice(0, 2).findIndex(p => p >= need); return i < 0 ? 2 : i; };
const reloads = (rule, step) => { let seen = 0; return [1, 2, 3].filter(k => k < step).map(k => { const at = STEPS.at(k), need = needOf(rule, A, seen), server = choose(need, at), got = at.at(server), before = seen; seen = Math.max(seen, got); return { k, need, before, server, got, noA: got < A, lost: got < N && before >= N }; }); };
export default () => {
const [step, setStep] = useState(4);
const [rule, setRule] = useState('both');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', line = 'var(--cds-text-secondary)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const loose = rule === 'any', pages = reloads(rule, step), now = pages.at(-1), used = step === 1 ? 2 : now.server, at = STEPS.at(step - 1), Y = i => 72 + i * 64, H = 52;
const seen = step === 1 || now.before === 0 ? 'nothing yet' : lsn(now.before);
const asked = i => step > 1 && i < used;
const from = i => 116 + i * 28;
const arrow = i => { const hot = i === used, b = Y(i) + 26, a = from(i); return <path key={i} d={`M270 ${a}H288C311 ${a} 311 ${b} 334 ${b}H${hot ? 466 : 468}`} fill='none' stroke={hot ? accent : line} strokeWidth={hot ? 2 : 1.5} strokeDasharray={hot ? 'none' : '4 4'} opacity={hot || asked(i) ? 1 : 0.35} markerEnd={hot ? 'url(#rr-arrow-used)' : 'url(#rr-arrow)'}/>; };
const word = i => step === 1 ? i === 2 ? 'INSERT A' : 'no read yet' : i === used ? rule === 'any' ? 'answers first' : 'far enough' : asked(i) ? 'too far behind' : i === 2 ? loose ? 'if none answers' : 'only after maxWait' : 'not asked';
const server = i => <g key={i}><rect x='470' y={Y(i)} width='266' height={H} rx='8' fill={i === used ? accent : 'none'} fillOpacity='0.12' stroke={i === used ? accent : edge} strokeWidth={i === used ? 2 : 1.25}/><text x='484' y={Y(i) + 22} fontWeight='600' fill={ink}>{NAMES.at(i)}</text><text x='484' y={Y(i) + 40} fontSize='12' fill={ink}>{`${i === 2 ? 'at' : 'replayed to'} ${lsn(at.at(i))}: ${has(at.at(i))}`}</text><text x='462' y={Y(i) + 18} textAnchor='end' fontSize='12' fontWeight={i === used ? 600 : 400} fill={i === used || asked(i) ? ink : quiet}>{word(i)}</text></g>;
const said = p => p.noA ? 'empty: your A is missing' : p.lost ? 'only A: N is gone' : has(p.got);
const ending = p => p.noA ? 'your A is missing' : p.lost ? 'the N you saw is gone' : `see ${has(p.got)}`;
const card = k => { const p = pages.find(q => q.k === k), x = 24 + (k - 1) * 242, cur = p && k === step - 1, wrong = p && (p.noA || p.lost); return <g key={k}><rect x={x} y='296' width='228' height={H} rx='8' fill={wrong ? bad : cur ? accent : 'none'} fillOpacity='0.12' stroke={wrong ? bad : cur ? accent : edge} strokeWidth={cur ? 2 : 1.25} strokeDasharray={p ? 'none' : '4 4'}/><text x={x + 14} y='318' fontSize='12' fill={p ? ink : quiet}>{`reload ${k}`}</text>{p && <text x={x + 14} y='336' fontWeight='600' fill={ink}>{said(p)}</text>}</g>; };
const btn = (on, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: off ? 'default' : 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 372' role='img' aria-label='Remember both positions, and no reload goes backwards' fontSize='13'>
<defs><marker id='rr-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={line}/></marker><marker id='rr-arrow-used' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='5' markerHeight='5' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Remember both positions, and no reload goes backwards</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>A read asks replica2 first, which runs 2 seconds late. Red: a note that should be there isn't.</text>
<g data-claude-anchor='session'><rect x='24' y='92' width='246' height='104' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='s-name' x='38' y='116' fontWeight='600' fill={ink}>Your session</text><text x='38' y='136' fontSize='12' fill={loose ? quiet : ink}>{loose ? 'last write: not kept' : `last write: ${lsn(A)}`}</text><text x='38' y='154' fontSize='12' fill={rule === 'both' ? ink : quiet}>{rule === 'both' ? `last seen: ${seen}` : 'last seen: not kept'}</text><text x='38' y='180' fontWeight='600' fill={ink}>{loose ? 'A read may go anywhere' : `A read needs ${lsn(step === 1 ? A : now.need)}`}</text></g>
<g data-claude-anchor='servers'>{[0, 1, 2].map(server)}</g><g data-claude-anchor='arrows'>{[0, 1, 2].map(arrow)}</g>
<g data-claude-anchor='pages'><text data-claude-text-id='pages' x='24' y='284' fontWeight='600' fill={ink}>What your page shows</text>{[1, 2, 3].map(card)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === 1 ? '1. You write A on the primary' : `${step}. ${step === 2 ? 'You reload at once' : step === 3 ? 'Someone writes N, you reload' : 'replica2 reaches A, you reload'}, and ${ending(now)}`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
<button type='button' disabled={step === 1} style={btn(false, step === 1)} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' disabled={step === 4} style={btn(false, step === 4)} onClick={() => setStep(s => Math.min(4, s + 1))}>Next</button></div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13, marginTop: 8 }}>
<button type='button' aria-pressed={rule === 'any'} style={btn(rule === 'any', false)} onClick={() => setRule('any')}>Any replica</button>
<button type='button' aria-pressed={rule === 'write'} style={btn(rule === 'write', false)} onClick={() => setRule('write')}>Last write</button>
<button type='button' aria-pressed={rule === 'both'} style={btn(rule === 'both', false)} onClick={() => setRule('both')}>Last write and last seen</button></div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>It commits at 0/100. replica1 will have it within milliseconds, and replica2 in 2 seconds.</span>}
{step === 2 && rule === 'any' && <span data-claude-text-id='say-2-any'>replica2 answers, and nobody checks how far it has got. Your own note isn't there.</span>}
{step === 2 && rule !== 'any' && <span data-claude-text-id='say-2'>replica2 hasn't reached your write, so the read goes on to replica1, which has.</span>}
{step === 3 && rule === 'any' && <span data-claude-text-id='say-3-any'>N commits at 0/140. replica2 still has neither note.</span>}
{step === 3 && rule === 'write' && <span data-claude-text-id='say-3-write'>N commits at 0/140, and replica1 has it already, so you see it. The session doesn't remember that.</span>}
{step === 3 && rule === 'both' && <span data-claude-text-id='say-3-both'>N commits at 0/140, and replica1 has it already, so you see it. The session then remembers 0/140.</span>}
{step === 4 && rule === 'any' && <span data-claude-text-id='say-4-any'>Two seconds after your write, replica2 has it at last. It will have N a little later.</span>}
{step === 4 && rule === 'write' && <span data-claude-text-id='say-4-write'>replica2 has your write now, so it may answer. It doesn't have N, which you saw one reload ago.</span>}
{step === 4 && rule === 'both' && <span data-claude-text-id='say-4-both'>replica2 has your write now, but not everything you've seen, so replica1 answers again.</span>}
</div>
</div>
</div>;
};
