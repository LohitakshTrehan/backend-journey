const LAST = 4;
export default () => {
const [step, setStep] = useState(LAST);
const edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)';
const seen = k => step >= k ? 1 : 0.25;
const box = (cx, cy, w, k) => <rect x={cx - w / 2} y={cy - 24} width={w} height='48' rx='8' fill={step === k ? accent : 'none'} fillOpacity='0.12' stroke={step === k ? accent : edge} strokeWidth={step === k ? 2 : 1.25}/>;
const op = (cx, cy, k) => <circle cx={cx} cy={cy} r='16' fill={step === k ? accent : 'none'} fillOpacity='0.12' stroke={step === k ? accent : edge} strokeWidth={step === k ? 2 : 1.25}/>;
const pill = (cx, cy) => <rect x={cx - 21} y={cy - 10} width='42' height='20' rx='10' fill={accent} fillOpacity='0.16'/>;
const btn = off => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
return <div>
<svg viewBox='0 0 760 350' role='img' aria-label='Forward computes values; backward sends each gradient back by the chain rule' fontSize='13'>
<defs><marker id='cg-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker><marker id='cg-back' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>Forward computes values; backward sends each gradient back by the chain rule</text>
<text data-claude-text-id='forward' x='24' y='50' fill={quiet}>L = (w × x + b)² in steps: p = w × x, z = p + b, L = z². ∂L/∂x is how fast L changes when x alone moves.</text>
<g data-claude-anchor='connectors' fill='none' stroke={quiet} strokeWidth='1.5'><path d='M130 104L196 136' markerEnd='url(#cg-arrow)'/><path d='M130 184L196 152' markerEnd='url(#cg-arrow)'/><path d='M226 144H265' markerEnd='url(#cg-arrow)'/><path d='M375 144L427 194' markerEnd='url(#cg-arrow)'/><path d='M130 264L425 211' markerEnd='url(#cg-arrow)'/><path d='M456 204H482' markerEnd='url(#cg-arrow)'/><path d='M578 204H596' markerEnd='url(#cg-arrow)'/><path d='M628 204H644' markerEnd='url(#cg-arrow)'/></g>
<g data-claude-anchor='slopes' fontSize='12' fontWeight='600'><g opacity={seen(4)}>{pill(172, 100)}<text data-claude-text-id='slope-x' x='172' y='104' textAnchor='middle' fill={ink}>× -2</text>{pill(172, 188)}<text data-claude-text-id='slope-w' x='172' y='192' textAnchor='middle' fill={ink}>× 3</text></g><g opacity={seen(3)}>{pill(426, 160)}<text data-claude-text-id='slope-p' x='426' y='164' textAnchor='middle' fill={ink}>× 1</text>{pill(290, 256)}<text data-claude-text-id='slope-b' x='290' y='260' textAnchor='middle' fill={ink}>× 1</text></g><g opacity={seen(2)}>{pill(604, 168)}<text data-claude-text-id='slope-z' x='604' y='172' textAnchor='middle' fill={ink}>× -2</text></g></g>
<g data-claude-anchor='node-x'>{box(80, 104, 100, 9)}<text data-claude-text-id='x-val' x='80' y='100' textAnchor='middle' fontWeight='600' fill={ink}>x = 3</text><text data-claude-text-id='x-grad' x='80' y='118' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(4)}>∂L/∂x = 4</text></g>
<g data-claude-anchor='node-w'>{box(80, 184, 100, 9)}<text data-claude-text-id='w-val' x='80' y='180' textAnchor='middle' fontWeight='600' fill={ink}>w = -2</text><text data-claude-text-id='w-grad' x='80' y='198' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(4)}>∂L/∂w = -6</text></g>
<g data-claude-anchor='node-b'>{box(80, 264, 100, 9)}<text data-claude-text-id='b-val' x='80' y='260' textAnchor='middle' fontWeight='600' fill={ink}>b = 5</text><text data-claude-text-id='b-grad' x='80' y='278' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(3)}>∂L/∂b = -2</text></g>
<g data-claude-anchor='op-mul'>{op(210, 144, 4)}<text data-claude-text-id='mul' x='210' y='149' textAnchor='middle' fontSize='15' fill={ink}>×</text></g>
<g data-claude-anchor='node-p'>{box(320, 144, 110, 9)}<text data-claude-text-id='p-val' x='320' y='140' textAnchor='middle' fontWeight='600' fill={ink}>p = -6</text><text data-claude-text-id='p-grad' x='320' y='158' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(3)}>∂L/∂p = -2</text></g>
<g data-claude-anchor='op-add'>{op(440, 204, 3)}<text data-claude-text-id='add' x='440' y='209' textAnchor='middle' fontSize='15' fill={ink}>+</text></g>
<g data-claude-anchor='node-z'>{box(530, 204, 96, 9)}<text data-claude-text-id='z-val' x='530' y='200' textAnchor='middle' fontWeight='600' fill={ink}>z = -1</text><text data-claude-text-id='z-grad' x='530' y='218' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(2)}>∂L/∂z = -2</text></g>
<g data-claude-anchor='op-square'>{op(612, 204, 2)}<text data-claude-text-id='square' x='612' y='209' textAnchor='middle' fontSize='15' fill={ink}>²</text></g>
<g data-claude-anchor='node-L'>{box(690, 204, 90, 1)}<text data-claude-text-id='L-val' x='690' y='200' textAnchor='middle' fontWeight='600' fill={ink}>L = 1</text><text data-claude-text-id='L-grad' x='690' y='218' textAnchor='middle' fontSize='12' fill={ink} opacity={seen(1)}>∂L/∂L = 1</text></g>
<g data-claude-anchor='backward' opacity={seen(1)}><path d='M730 306H30' fill='none' stroke={accent} strokeWidth='1.5' strokeDasharray='6 4' markerEnd='url(#cg-back)'/><text data-claude-text-id='backward-words' x='380' y='328' textAnchor='middle' fill={ink}>Backward: each gradient is the one after it, on its right, times the local slope in blue</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{step === 0 ? 'Forward: p = -6, z = -1, L = 1' : step === 1 ? '∂L/∂L = 1' : step === 2 ? '∂L/∂z = 1 × -2 = -2' : step === 3 ? '∂L/∂p = -2 × 1 = -2, and ∂L/∂b is the same' : '∂L/∂w = -2 × 3 = -6, and ∂L/∂x = -2 × -2 = 4'}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' disabled={step === 0} style={btn(step === 0)} onClick={() => setStep(n => Math.max(0, n - 1))}>Back</button>
<button type='button' disabled={step === LAST} style={btn(step === LAST)} onClick={() => setStep(n => Math.min(LAST, n + 1))}>Next</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{step === 0 && <span data-claude-text-id='say-0'>Left to right, each value comes from its inputs. No gradient is known yet.</span>}
{step === 1 && <span data-claude-text-id='say-1'>Backward starts at the loss itself: when L moves, L moves exactly as much.</span>}
{step === 2 && <span data-claude-text-id='say-2'>The slope of z² is 2z, and z is -1 here, so the square's local slope is -2.</span>}
{step === 3 && <span data-claude-text-id='say-3'>A sum moves exactly as much as whichever input moved, so both of its local slopes are 1.</span>}
{step === 4 && <span data-claude-text-id='say-4'>In w × x, the slope for w is x's value, 3, and the slope for x is w's value, -2. The -6 says: raise w a little, and L falls about six times as much.</span>}
</div>
</div>
</div>;
};
