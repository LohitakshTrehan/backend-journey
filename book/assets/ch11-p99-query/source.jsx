const SECONDS = 300, BOUNDS = [0.01, 0.75, 1];
const COPIES = [{ name: 'copy A', counts: [990, 990, 990] }, { name: 'copy B', counts: [0, 0, 10] }];
const rate = counts => counts.map(c => c / SECONDS);
const sumByLe = COPIES.map(c => rate(c.counts)).reduce((a, b) => a.map((v, i) => v + b.at(i)));
const quantile = (q, bounds, sums, from) => { const rank = q * sums.at(-1), i = sums.findIndex(v => v >= rank - 1e-9), low = i === 0 ? from : bounds.at(i - 1), before = i === 0 ? 0 : sums.at(i - 1); return low + (bounds.at(i) - low) * (rank - before) / (sums.at(i) - before); };
export default () => {
const [step, setStep] = useState(4);
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)';
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' };
const X = i => 424 + i * 106, show = v => v === 0 ? '0' : Number.isInteger(v) ? `${v}` : `${v < 1 ? v.toFixed(3) : v.toFixed(2)}`;
const dim = n => ({ opacity: step >= n ? 1 : 0.25, transition: 'opacity 0.3s ease' });
const band = (n, y, h) => step === n ? <rect x='14' y={y} width='732' height={h} rx='8' fill={accent} fillOpacity='0.1' stroke={accent} strokeWidth='2'/> : null;
const line = (y, name, values) => <g key={`${y}`}>{name !== '' && <text x='344' y={y} fontSize='12' fill={quiet}>{name}</text>}{values.map((v, i) => <text key={i} x={X(i) + 78} y={y} textAnchor='end' fill={ink}>{show(v)}</text>)}</g>;
const answer = quantile(0.99, BOUNDS, sumByLe, 0.005);
const btn = { font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: '1px solid var(--cds-chart-axis)', background: 'transparent', color: ink, cursor: 'pointer' };
return <div>
<svg viewBox='0 0 760 398' role='img' aria-label='The query adds the copies first, and takes the percentile last' fontSize='13'>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The query adds the copies first, and takes the percentile last</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Copy A answered 990 requests in 10 ms each, copy B 10 in 1 s each, all in the last 5 minutes.</text>
<g data-claude-anchor='columns' fontSize='12'><text data-claude-text-id='h-le' x='344' y='84' fill={quiet}>up to (le)</text><text data-claude-text-id='h-1' x={X(0) + 78} y='84' textAnchor='end' fill={quiet}>10 ms</text><text data-claude-text-id='h-2' x={X(1) + 78} y='84' textAnchor='end' fill={quiet}>750 ms</text><text data-claude-text-id='h-3' x={X(2) + 78} y='84' textAnchor='end' fill={quiet}>1 s</text><path d='M24 94H736' stroke={edge} strokeWidth='1.25'/></g>
<g data-claude-anchor='layer-1' style={dim(1)}>{band(1, 100, 66)}<text data-claude-text-id='q1' x='28' y='124' style={mono} fontSize='12' fill={ink}>..._seconds_bucket[5m]</text><text data-claude-text-id='q1-is' x='28' y='146' fontSize='12' fill={quiet}>a counter for each copy and bucket</text>{line(124, 'copy A', COPIES.at(0).counts)}{line(148, 'copy B', COPIES.at(1).counts)}</g>
<g data-claude-anchor='layer-2' style={dim(2)}>{band(2, 174, 66)}<text data-claude-text-id='q2' x='28' y='198' style={mono} fontSize='12' fill={ink}>rate( ... )</text><text data-claude-text-id='q2-is' x='28' y='220' fontSize='12' fill={quiet}>how fast each one grew, a second</text>{line(198, 'copy A', rate(COPIES.at(0).counts))}{line(222, 'copy B', rate(COPIES.at(1).counts))}</g>
<g data-claude-anchor='layer-3' style={dim(3)}>{band(3, 248, 56)}<text data-claude-text-id='q3' x='28' y='272' style={mono} fontSize='12' fill={ink}>sum by (le, ...) ( ... )</text><text data-claude-text-id='q3-is' x='28' y='293' fontSize='12' fill={quiet}>the copies, added bucket by bucket</text>{line(282, 'both', sumByLe)}</g>
<g data-claude-anchor='layer-4' style={dim(4)}>{band(4, 312, 70)}<text data-claude-text-id='q4' x='28' y='338' style={mono} fontSize='12' fill={ink}>histogram_quantile(0.99, ... )</text><text data-claude-text-id='q4-is' x='28' y='360' fontSize='12' fill={quiet}>where 99% of the total is reached</text><text x='344' y='342' fontSize='15' fontWeight='600' fill={ink}>{`${(answer * 1000).toFixed(0)} ms`}</text><text x='344' y='364' fontSize='12' fill={ink}>{`99% of ${show(sumByLe.at(-1))} is ${show(0.99 * sumByLe.at(-1))}, and the 10 ms bucket gets there`}</text></g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
<button type='button' style={{ ...btn, opacity: step === 1 ? 0.45 : 1 }} disabled={step === 1} onClick={() => setStep(s => Math.max(1, s - 1))}>Back</button>
<button type='button' style={{ ...btn, opacity: step === 4 ? 0.45 : 1 }} disabled={step === 4} onClick={() => setStep(s => Math.min(4, s + 1))}>Next</button><span>{`Layer ${step} of 4`}</span></div>
<div aria-live='polite' style={{ minHeight: 62, marginTop: 12 }}>
{step === 1 && <span data-claude-text-id='say-1'>Each bucket includes the smaller ones. Copy A's 990 requests are in all three, and copy B's 10 only in the last. The other 12 buckets are left out here.</span>}
{step === 2 && <span data-claude-text-id='say-2'>990 in 300 seconds is 3.30 a second. rate uses how much each counter grew, not its total, so it doesn't matter when each copy started.</span>}
{step === 3 && <span data-claude-text-id='say-3'>The copies disappear, and the buckets stay. Keep le in the list, or there'd be no buckets left to find a percentile in.</span>}
{step === 4 && <span data-claude-text-id='say-4'>10 ms, the real p99. Taking a percentile of each copy first and averaging the two would have said about 505 ms.</span>}
</div>
</div>
</div>;
};
