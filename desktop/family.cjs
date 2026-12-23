const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { run, stat, readJson, saveJson, readReceipt } = require('../jacked-kids.cjs');

const levels = ['off', 'light', 'normal', 'strict'];
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const sameFolder = (a, b) => path.relative(a, b) === '';
const localPath = value => typeof value === 'string' && path.isAbsolute(value)
  && !/^[\\/]{2}/.test(value) && !!path.basename(value);

function readCard(folder) {
  const dir = path.join(folder, '.jacked-kids');
  stat(dir);
  const file = path.join(dir, 'player-card.json');
  const data = readJson(file);
  if (data === undefined) return { file, data: {
    version: 1, kid: {}, grownups: { strictness: 'normal' },
    learning: { streak: { current: 0, best: 0, lastDate: null }, wall: [] }
  } };
  if (data?.version !== 1 || !levels.includes(data.grownups?.strictness)
      || !Array.isArray(data.learning?.wall)
      || !data.learning.wall.every(entry => typeof entry?.kidName === 'string')) {
    throw new Error('Check player-card.json before changing learning settings.');
  }
  return { file, data };
}

function createFamily({ dataDir, defaultDir }) {
  const settings = path.join(dataDir, 'family.json');
  fs.mkdirSync(dataDir, { recursive: true });
  stat(dataDir);
  const saved = readJson(settings);
  let family = saved === undefined ? { projects: [], selected: null } : saved;
  if (!isObject(family) || !Array.isArray(family.projects)
      || !family.projects.every(item => typeof item?.id === 'string' && localPath(item.folder))
      || (family.projects.length && !family.projects.some(item => item.id === family.selected))) {
    throw new Error('Check family.json. The list of projects could not be read.');
  }

  function current() {
    const active = family.projects.find(item => item.id === family.selected);
    if (!active) throw new Error('Choose a project first.');
    return active;
  }

  function pathFor(kind) {
    const { folder } = current();
    if (!stat(folder)?.isDirectory() || !sameFolder(folder, fs.realpathSync.native(folder))) {
      throw new Error('The project moved. Choose its folder again.');
    }
    stat(path.join(folder, '.jacked-kids-kit'));
    if (!stat(path.join(folder, '.jacked-kids-kit', 'install.json'))?.isFile()) {
      throw new Error('Missing Jacked Kids installation. Choose the original project folder.');
    }
    if (kind === 'folder') return folder;
    if (kind !== 'hub') throw new Error('Unknown project destination.');
    const page = path.join(folder, 'index.html');
    if (!stat(page)?.isFile()) throw new Error('Missing index.html in the project folder.');
    return page;
  }

  function snapshot() {
    const projects = family.projects.map(({ id, folder }) => ({ id, name: path.basename(folder) }));
    if (!projects.length) return { projects, current: null };
    const { id, folder } = current();
    const result = { id, name: path.basename(folder), folder, state: 'error', error: '',
      learning: 'normal', points: 0, concepts: [] };
    try {
      result.state = run('status', pathFor('folder'));
      const { data } = readCard(folder);
      result.learning = data.grownups.strictness;
      result.concepts = data.learning.wall.map(entry => entry.kidName);
      result.points = result.concepts.length * 10;
    } catch (error) {
      result.error = error.message;
    }
    return { projects, current: result };
  }

  function choose(projects, selected) {
    const next = { projects, selected };
    saveJson(settings, next);
    family = next;
    return snapshot();
  }

  function select(id) {
    if (!family.projects.some(item => item.id === id)) throw new Error('Unknown project.');
    return choose(family.projects, id);
  }

  function add(folder = defaultDir) {
    if (!localPath(folder)) throw new Error('Choose a local project folder.');
    stat(folder);
    const kit = path.join(folder, '.jacked-kids-kit');
    stat(kit);
    // Opening an installed project must respect an earlier choice to turn it off.
    const manifest = path.join(kit, 'install.json');
    // A registered but incomplete project needs the dashboard recovery controls.
    if (stat(manifest)) readReceipt(manifest);
    else run('on', folder);
    const canonical = fs.realpathSync.native(folder);
    const existing = family.projects.find(item => sameFolder(item.folder, canonical));
    if (existing) return select(existing.id);
    const id = randomUUID();
    return choose([...family.projects, { id, folder: canonical }], id);
  }

  function setBuddy(enabled) {
    if (typeof enabled !== 'boolean') throw new Error('Choose on or off.');
    run(enabled ? 'on' : 'off', pathFor('folder'), { create: false });
    return snapshot();
  }

  function setLearning(value) {
    if (!levels.includes(value)) throw new Error('Unknown learning setting.');
    const folder = pathFor('folder');
    run('status', folder);
    const { file, data } = readCard(folder);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    data.grownups.strictness = value;
    data.grownups.lastChanged = new Date().toISOString().slice(0, 10);
    saveJson(file, data);
    return snapshot();
  }

  const folders = () => family.projects.map(item => item.folder);

  return { add, select, setBuddy, setLearning, snapshot, pathFor, folders };
}

module.exports = { createFamily };
