const LEAKS = [
{ id: 'none', button: 'No leak', end: 'No leak: every arrow at the test set points into it' },
{ id: 'copies', button: 'Copies', end: '110 of 1,115 test rows have a copy in training' },
{ id: 'features', button: 'Features', end: '4,267 words, chosen by every message; the training rows alone give 3,120' },
{ id: 'threshold', button: 'Threshold', end: 'Precision reads 98.4% to 99.2%. Chosen on validation, it\'s 95.0% to 97.0%' }];
export default () => {
const [id, setId] = useState('none');
const ink = 'var(--cds-text-primary)', quiet = 'var(--cds-text-secondary)', edge = 'var(--cds-chart-axis)', accent = 'var(--cds-chart-categorical-1)', bad = 'var(--cds-chart-status-critical)';
const leak = LEAKS.find(l => l.id === id), copies = id === 'copies', features = id === 'features', tuned = id === 'threshold';
const red = (d, y) => <g fill='none'>{y > 0 && <path d={`M370 ${y}H390`} stroke='var(--cds-surface-1)' strokeWidth='8'/>}<path d={d} stroke={bad} strokeWidth='2' markerEnd='url(#wf-leak)'/></g>;
const btn = on => ({ font: 'inherit', fontSize: 13, padding: '6px 12px', borderRadius: 8, border: on ? '2px solid var(--cds-chart-categorical-1)' : '1px solid var(--cds-chart-axis)', background: on ? 'color-mix(in srgb, var(--cds-chart-categorical-1) 12%, transparent)' : 'transparent', color: ink, cursor: 'pointer' });
return <div>
<svg viewBox='0 0 760 392' role='img' aria-label='The test set only receives: an arrow out of it is a leak' fontSize='13'>
<defs><marker id='wf-arrow' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-text-secondary)'/></marker><marker id='wf-leak' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='6' markerHeight='6' orient='auto-start-reverse'><path d='M0 0L10 5L0 10z' fill='var(--cds-chart-status-critical)'/></marker></defs>
<text data-claude-text-id='title' x='24' y='30' fontSize='15' fontWeight='600' fill={ink}>The test set only receives: an arrow out of it is a leak</text>
<text data-claude-text-id='subtitle' x='24' y='50' fill={quiet}>The lab's three sets of messages, and what each one is for.</text>
<g data-claude-anchor='data'><rect x='24' y='66' width='712' height='54' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/>
{!copies && <text data-claude-text-id='data-name' x='380' y='89' textAnchor='middle' fontWeight='600' fill={ink}>5,574 messages, split by a hash of each message's text</text>}{!copies && <text data-claude-text-id='data-line' x='380' y='108' textAnchor='middle' fontSize='12' fill={quiet}>Every copy of a message lands on the same side, and keeps it as data grows</text>}
{copies && <text data-claude-text-id='rows-name' x='380' y='89' textAnchor='middle' fontWeight='600' fill={ink}>5,574 messages, split row by row</text>}{copies && <text data-claude-text-id='rows-line' x='380' y='108' textAnchor='middle' fontSize='12' fill={quiet}>A message and its copy can land on different sides</text>}</g>
<g data-claude-anchor='connectors' fill='none' stroke={quiet} strokeWidth='1.5'><path d='M100 120V176' markerEnd='url(#wf-arrow)'/><path d='M380 120V176' markerEnd='url(#wf-arrow)'/><path d='M660 120V176' markerEnd='url(#wf-arrow)'/><path d='M100 270V326' markerEnd='url(#wf-arrow)'/><path d='M380 270V326' markerEnd='url(#wf-arrow)' opacity={tuned ? 0.25 : 1}/><path d='M488 356H712V272' markerEnd='url(#wf-arrow)'/></g>
<g data-claude-anchor='set-train'><rect x='24' y='178' width='216' height='92' rx='8' fill='none' stroke={copies ? bad : edge} strokeWidth={copies ? 2 : 1.25}/><text data-claude-text-id='train-name' x='40' y='202' fontWeight='600' fill={ink}>Training · 60%</text><text data-claude-text-id='train-a' x='40' y='222' fontSize='12' fontWeight={features ? 600 : 400} fill={features ? bad : ink}>Learns the words to look for</text><text data-claude-text-id='train-b' x='40' y='239' fontSize='12' fill={ink}>Learns the weights</text><text data-claude-text-id='train-c' x='40' y='256' fontSize='12' fill={ink}>Chooses the model's settings</text></g>
<g data-claude-anchor='set-valid'><rect x='272' y='178' width='216' height='92' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='valid-name' x='288' y='202' fontWeight='600' fill={ink}>Validation · 20%</text><g opacity={tuned ? 0.35 : 1}><text data-claude-text-id='valid-a' x='288' y='222' fontSize='12' fill={ink}>Chooses the threshold</text><text data-claude-text-id='valid-b' x='288' y='239' fontSize='12' fill={ink}>for 98% precision</text></g></g>
<g data-claude-anchor='set-test'><rect x='520' y='178' width='216' height='92' rx='8' fill={accent} fillOpacity='0.12' stroke={accent} strokeWidth='2'/><text data-claude-text-id='test-name' x='536' y='202' fontWeight='600' fill={ink}>Test · 20%</text><text data-claude-text-id='test-a' x='536' y='222' fontSize='12' fill={ink}>Measured once, at the end</text><text data-claude-text-id='test-b' x='536' y='239' fontSize='12' fill={ink}>The number you report</text></g>
<g data-claude-anchor='model'><rect x='24' y='328' width='464' height='40' rx='8' fill='none' stroke={edge} strokeWidth='1.25'/><text data-claude-text-id='model-name' x='256' y='352' textAnchor='middle' fontWeight='600' fill={ink}>The model and its threshold</text></g>
<text data-claude-text-id='applied' x='600' y='376' textAnchor='middle' fontSize='12' fill={quiet}>applied once</text>
{copies && <g data-claude-anchor='leak-copies'>{red('M580 178V152H180V176', 152)}<text data-claude-text-id='leak-copies' x='396' y='143' fontSize='12' fontWeight='600' fill={bad}>leak: copies of its messages</text></g>}
{features && <g data-claude-anchor='leak-features'>{red('M560 270V300H180V272', 300)}<text data-claude-text-id='leak-features' x='396' y='317' fontSize='12' fontWeight='600' fill={bad}>leak: its words</text></g>}
{tuned && <g data-claude-anchor='leak-threshold'>{red('M580 270V338H490', 0)}<text data-claude-text-id='leak-threshold' x='592' y='308' fontSize='12' fontWeight='600' fill={bad}>leak: its labels</text></g>}
</svg>
<div style={{ padding: '4px 21px 8px', color: ink, fontSize: 14, lineHeight: 1.45 }}>
<div aria-live='polite' style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{leak.end}</div>
<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 13 }}>
{LEAKS.map(l => <button key={l.id} type='button' aria-pressed={l.id === id} style={btn(l.id === id)} onClick={() => setId(l.id)}>{l.button}</button>)}
</div>
<div aria-live='polite' style={{ minHeight: 42, marginTop: 12 }}>
{id === 'none' && <span data-claude-text-id='say-none'>Everything is learned and chosen first. Then the finished model meets the test messages, once.</span>}
{copies && <span data-claude-text-id='say-copies'>The model trained on those very messages, so for them the test can measure memory instead of judgment. How much depends on the model, and the score doesn't say.</span>}
{features && <span data-claude-text-id='say-features'>The test messages helped decide which words count, and how rare each one is. The scores moved only a little here, but nothing warns you when they move a lot.</span>}
{tuned && <span data-claude-text-id='say-threshold'>The same messages set the threshold and then grade it, so the test meets its 98% target by construction. Both ranges cover three different splits.</span>}
</div>
</div>
</div>;
};
