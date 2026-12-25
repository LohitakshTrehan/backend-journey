const CARS = [{ n: 0, p: 3, way: 'UP', e: 9 }, { n: 1, p: 6, way: 'DOWN', e: 0 }, { n: 2, p: 1, way: 'IDLE', e: 1 }];
const legs = (car, f, d) => { const sign = car.way === 'UP' ? 1 : -1; return car.way === 'IDLE' || (car.way === d && (f - car.p) * sign >= 0) ? [Math.abs(car.p - f)] : [Math.abs(car.p - car.e), Math.abs(car.e - f)]; };
const cost = (car, f, d) => legs(car, f, d).reduce((a, b) => a + b, 0);
const winner = (f, d) => CARS.reduce((best, car) => cost(car, f, d) < cost(best, f, d) ? car : best);
const wayAt = (f, d) => f === 9 ? 'DOWN' : f === 0 ? 'UP' : d;
const count = n => `${n} ${n === 1 ? 'floor' : 'floors'}`;
const why = (f, d) => {
const won = winner(f, d), far = car => Math.abs(car.p - f), near = CARS.find(c => far(c) < far(won) && CARS.every(o => far(c) <= far(o))), tied = CARS.find(c => c.n > won.n && cost(c, f, d) === cost(won, f, d));
const tie = tied ? ` Cars ${won.n} and ${tied.n} tie at ${cost(won, f, d)}, and the lower number wins.` : '';
return near ? `Car ${near.n} is ${far(near) === 0 ? 'at that floor already' : `nearer, ${count(far(near))} away`}, but it's ${near.way === d ? 'already past that floor' : `going ${near.way}`}, so it must finish its sweep first: ${count(legs(near, f, d).at(0))} to its last stop, then ${legs(near, f, d).at(1)} back.${tie}` : far(won) === 0 ? `Car ${won.n} is at that floor already, with no sweep to finish first.${tie}` : `No car is nearer than car ${won.n}, and it can go straight there.${tie}`;
};
export default () => {
const [floor, setFloor] = useState(7);
const [dir, setDir] = useState('UP');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', tint = 'var(--cds-chart-reference-tint)', page = 'var(--cds-surface-1)';
const way = wayAt(floor, dir), won = winner(floor, way), X = n => 84 + n * 224, Y = f => 104 + (9 - f) * 24;
const btn = (o, off) => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: o ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: o ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer', opacity: off ? 0.45 : 1 });
const between = (from, to) => (Math.abs(from - to) === 1 ? Y(from) : (Y(from) + Y(to)) / 2) + 5;
const heads = car => car.way === 'UP' ? 'going UP, last stop 9' : car.way === 'DOWN' ? 'going DOWN, last stop 0' : 'idle';
const column = car => { const mine = car.n === won.n, route = legs(car, floor, way), x = X(car.n), line = mine ? accent : quiet, head = mine ? 'url(#cost-arrow-hot)' : 'url(#cost-arrow)';
return <g key={car.n}><text x={x} y='80' fill={quiet}><tspan fontWeight='600' fill={ink}>{`Car ${car.n}`}</tspan>{` ${heads(car)}`}</text>
<path d={`M${x + 18} ${Y(9)}V${Y(0)}`} stroke={edge} strokeWidth='1.25'/>
{route.length === 1 && car.p !== floor && <g><path d={`M${x + 56} ${Y(car.p)}V${Y(floor)}`} fill='none' stroke={line} strokeWidth='2' markerEnd={head}/><text x={x + 66} y={between(car.p, floor)} fill={ink}>{route.at(0)}</text></g>}
{route.length === 2 && <g><path d={`M${x + 56} ${Y(car.p)}V${Y(car.e)}H${x + 96}${car.e === floor ? '' : `V${Y(floor)}`}`} fill='none' stroke={line} strokeWidth='2' strokeLinejoin='round' markerEnd={head}/><text x={x + 66} y={between(car.p, car.e)} fill={ink}>{route.at(0)}</text>{car.e !== floor && <text x={x + 106} y={between(car.e, floor)} fill={ink}>{route.at(1)}</text>}</g>}
<rect x={x} y={Y(car.p) - 10} width='36' height='20' rx='4' fill={page} stroke={mine ? accent : ink} strokeWidth={mine ? 2 : 1.5}/>{car.way === 'IDLE' ? <path d={`M${x + 12} ${Y(car.p)}h12`} stroke={ink} strokeWidth='2'/> : <path d={car.way === 'UP' ? `M${x + 12} ${Y(car.p) + 4}h12l-6 -9z` : `M${x + 12} ${Y(car.p) - 4}h12l-6 9z`} fill={ink}/>}
<text x={x} y='354' fontWeight={mine ? 600 : 400} fill={ink}>{`${route.length === 2 ? `${route.join(' + ')} = ` : ''}${count(cost(car, floor, way))}${mine ? ': takes it' : ''}`}</text></g>; };
return <div>
<svg viewBox='0 0 760 378' role='img' aria-label='A car past the call, or going the other way, pays for the rest of its sweep' fontSize='13'>
<defs><marker id='cost-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={quiet}/></marker><marker id='cost-arrow-hot' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill={accent}/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>A car past the call, or going the other way, pays for the rest of its sweep</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>Grey band: someone on that floor calls. Beside each shaft, the car's route there. The fewest floors wins.</text>
<rect data-claude-anchor='call' x='56' y={Y(floor) - 12} width='680' height='24' rx='4' fill={tint}/>
<g data-claude-anchor='floors'>{[9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map(f => <text key={f} x='24' y={Y(f) + 4} fontWeight={f === floor ? 600 : 400} fill={f === floor ? ink : quiet}>{f}</text>)}</g>
<text x='726' y={Y(floor) + 4} textAnchor='end' fontWeight='600' fill={ink}>{way}</text>
<g data-claude-anchor='cars'>{CARS.map(column)}</g>
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{`${way === 'UP' ? 'An UP' : 'A DOWN'} call at floor ${floor} costs ${cost(CARS.at(0), floor, way)}, ${cost(CARS.at(1), floor, way)} and ${cost(CARS.at(2), floor, way)} floors. Car ${won.n} takes it.`}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 13 }}>
<label style={{ display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap', marginRight: 12 }}>{`The call's floor: ${floor}`}<input type='range' min='0' max='9' step='1' value={floor} onChange={e => setFloor(Number(e.target.value))} style={{ width: 176 }}/></label>
<button type='button' aria-pressed={way === 'UP'} disabled={floor === 9} style={btn(way === 'UP', floor === 9)} onClick={() => setDir('UP')}>UP</button>
<button type='button' aria-pressed={way === 'DOWN'} disabled={floor === 0} style={btn(way === 'DOWN', floor === 0)} onClick={() => setDir('DOWN')}>DOWN</button>
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>{why(floor, way)}</div>
</div>
</div>;
};
