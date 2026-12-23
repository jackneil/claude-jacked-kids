'use strict';

const byId = id => document.getElementById(id);
const checks = {
  off: 'The buddy explains ideas without asking questions. No new points are recorded.',
  light: 'Occasional questions about the biggest ideas. A child can always skip.',
  normal: 'One quick question about a new idea before an upgrade. Skipping is always okay.',
  strict: 'Quick questions plus occasional reviews of earlier ideas. Kids can still skip.'
};
const accountLabels = {
  starting: 'Starting...', missing: 'Set up accounts', downloading: 'Downloading...',
  unsupported: 'Try again', error: 'Try again'
};

let snapshot;
let activeAction = null;
let afterRefresh = null;
let refreshPending = false;

function showProject(project, assistants) {
  const active = project.state === 'on';
  const broken = project.state === 'error';
  const unavailable = broken || Boolean(project.error);
  byId('name').textContent = project.name;
  byId('path').textContent = project.folder;
  byId('issue').hidden = !unavailable;
  byId('issue').textContent = project.error || 'Check the project folder, then refresh.';
  byId('buddy').hidden = broken;
  byId('buddy').setAttribute('aria-checked', String(active));
  byId('recover-off').hidden = !broken;
  byId('recover-on').hidden = !broken;
  byId('mode').textContent = broken ? 'Needs attention' : active ? 'On' : 'Off';
  byId('buddy-info').textContent = broken
    ? 'The buddy may still be active. Check the message below.'
    : active
      ? 'On for new chats in this folder. Turn off to keep playing without the buddy.'
      : 'Off for new chats. Existing chats keep their instructions. Creations and progress stay here.';

  byId('build-help').textContent = active
    ? 'Choose an assistant, review folder trust together and start a new chat. Try “Make the stars into tacos!”'
    : 'Turn the buddy on to build. You can still open your creations.';
  const list = byId('assistants');
  const previous = document.activeElement.dataset.assistant;
  list.replaceChildren();
  for (const assistant of assistants) {
    const button = document.createElement('button');
    const detail = document.createElement('span');
    button.dataset.assistant = assistant.id;
    button.textContent = assistant.name;
    button.disabled = !active || !assistant.available;
    detail.textContent = !assistant.available ? 'Not found' : active ? 'Launch ↗' : 'Detected';
    button.append(detail);
    button.addEventListener('click', () => run('launch', assistant.id));
    list.append(button);
    if (assistant.id === previous) button.focus({ preventScroll: true });
  }
  byId('missing').hidden = assistants.every(assistant => assistant.available);

  document.querySelector('fieldset').disabled = unavailable;
  for (const radio of document.querySelectorAll('[name=learning]')) {
    radio.checked = !unavailable && radio.value === project.learning;
  }
  byId('learning-info').textContent = unavailable ? 'Resolve the issue above to change this setting.' : checks[project.learning];
  byId('points').textContent = unavailable ? '' : project.points.toLocaleString() + ' Brain Points';
  byId('points').hidden = unavailable;
  byId('progress').textContent = unavailable ? 'Progress is unavailable.'
    : project.concepts.length ? 'Ideas learned in this project'
      : 'Each idea learned earns 10 points. New ideas will show up here after a Brain Boost.';
  byId('concepts').replaceChildren();
  if (!unavailable) {
    for (const concept of project.concepts) {
      const item = document.createElement('li');
      item.textContent = concept;
      byId('concepts').append(item);
    }
  }
}

function showAccounts({ state, message }) {
  const button = byId('accounts-open');
  byId('accounts').hidden = false;
  byId('accounts-info').textContent = message;
  button.textContent = accountLabels[state] || 'Open accounts';
  // A disabled button would drop keyboard focus while the parent waits.
  button.setAttribute('aria-disabled', String(state === 'starting' || state === 'downloading'));
}

function render({ projects, current, assistants, version, updates, accounts }) {
  byId('loading').hidden = true;
  byId('welcome').hidden = Boolean(current);
  byId('dashboard').hidden = !current;
  const select = byId('projects');
  select.hidden = projects.length === 0;
  select.replaceChildren();
  for (const project of projects) {
    const option = new Option(project.name, project.id);
    option.selected = project.id === current?.id;
    select.append(option);
  }
  if (current) showProject(current, assistants);
  showAccounts(accounts);
  byId('version').textContent = 'v' + version;
  byId('automatic-label').hidden = false;
  byId('automatic').checked = updates.automatic;
  byId('update-info').textContent = updates.message;
  const update = byId('update');
  update.hidden = false;
  update.disabled = updates.busy;
  update.textContent = updates.ready ? 'Install and restart' : 'Check for updates';
}

async function run(action, value, background = false) {
  // A tray or updater event can arrive while a native folder picker is open.
  if (activeAction) {
    if (action === 'refresh') refreshPending = true;
    else if (activeAction === 'refresh' && !afterRefresh) afterRefresh = { action, value };
    else if (snapshot) render(snapshot);
    return;
  }
  activeAction = action;
  const failure = byId('failure');
  if (!background) {
    failure.hidden = true;
    byId('status').textContent = '';
  }
  document.body.setAttribute('aria-busy', 'true');
  try {
    const next = await window.kids.run(action, value);
    const changed = snapshot && next.current && snapshot.current?.id !== next.current.id;
    render(next);
    snapshot = next;
    if (changed) byId('name').focus();
    if (action === 'learning') byId('status').textContent = 'Learning checks saved.';
    if (action === 'refresh' && !background) byId('status').textContent = 'Dashboard refreshed.';
  } catch (error) {
    if (snapshot) render(snapshot);
    byId('loading').hidden = true;
    if (!background || failure.hidden) {
      failure.textContent = error.message || 'Something went wrong. Please refresh and try again.';
      failure.hidden = false;
      failure.scrollIntoView({ block: 'nearest' });
    }
  } finally {
    activeAction = null;
    document.body.removeAttribute('aria-busy');
    // A focus refresh must never eat the first click in a newly opened window.
    if (afterRefresh) {
      const next = afterRefresh;
      afterRefresh = null;
      run(next.action, next.value);
    } else if (refreshPending) {
      refreshPending = false;
      run('refresh', undefined, true);
    }
  }
}

for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => run(button.dataset.action));
}
byId('projects').addEventListener('change', event => run('select', event.target.value));
byId('buddy').addEventListener('click', () => run('buddy', snapshot.current.state !== 'on'));
byId('recover-off').addEventListener('click', () => run('buddy', false));
byId('recover-on').addEventListener('click', () => run('buddy', true));
document.querySelector('fieldset').addEventListener('change', event => run('learning', event.target.value));
byId('automatic').addEventListener('change', event => run('automatic', event.target.checked));
byId('update').addEventListener('click', () => run(snapshot.updates.ready ? 'update' : 'check'));
byId('accounts-open').addEventListener('click', event => {
  if (event.currentTarget.getAttribute('aria-disabled') === 'true') return;
  run(snapshot.accounts.setup ? 'accounts-setup' : 'accounts');
});
window.kids.onChange(() => run('refresh', undefined, true));
run('refresh');
