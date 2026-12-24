// The agent's page (Chapter 46): run a task, and approve or reject the changes it asks for. The page
// shows each pending call exactly as the agent will make it: the user approves what will happen.
const $ = (id) => document.getElementById(id);
let runId = null;
let seenSteps = null; // the run's steps when its pending calls were shown: a decision applies to those

function show(run) {
  runId = run.id;
  seenSteps = run.steps;
  $('status').textContent = run.status === 'stopped' ? `Stopped: ${run.stopReason}` : run.status === 'waiting' ? 'Waiting for your approval' : run.status === 'done' ? `Done in ${run.steps} steps${run.stopReason === 'length' ? ', but the answer was cut short' : ''}` : run.status;
  $('pending').hidden = run.status !== 'waiting';
  $('calls').textContent = run.pending.map((c) => `${c.name} ${JSON.stringify(c.arguments, null, 2)}`).join('\n\n');
  $('answer').textContent = run.answer ?? '';
}

async function send(path, body) {
  $('status').textContent = 'Working…';
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const json = await res.json();
  if (!res.ok) {
    $('status').textContent = json.error?.message ?? `Failed: ${res.status}`;
    return;
  }
  show(json);
}

$('task').addEventListener('submit', (e) => {
  e.preventDefault();
  send('/ai/agent', { task: new FormData(e.target).get('task') });
});
$('approve').addEventListener('click', () => send(`/ai/agent/${runId}/approve`, { steps: seenSteps }));
$('reject').addEventListener('click', () => send(`/ai/agent/${runId}/reject`, { steps: seenSteps }));
