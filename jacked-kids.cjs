#!/usr/bin/env node
// No global configuration, package manager, or provider credentials needed.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const plugin = path.join(__dirname, 'plugins', 'claude-jacked-kids');
const templates = path.join(plugin, 'skills', 'build-my-arcade', 'templates');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const guide = '.jacked-kids-kit/guide';
const receipt = '.jacked-kids-kit/install.json';
const entrypoints = ['AGENTS.md', 'CLAUDE.md'];

function rules() {
  const persona = fs.readFileSync(path.join(plugin, 'agents/kid-buddy.md'), 'utf8')
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const adapter = fs.readFileSync(path.join(__dirname, 'project-mode.md'), 'utf8');
  return {
    'AGENTS.md': adapter.trim() + '\n\n' + persona.trim() + '\n',
    'CLAUDE.md': '<!-- Managed by jacked-kids. Follow the shared project rules below. -->\n@AGENTS.md\n'
  };
}

// Never follow a link to another folder or truncate a family's files.
function stat(file) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (info?.isSymbolicLink()) throw new Error('Refusing a linked path: ' + file);
  return info;
}

function checkGuide(root) {
  const names = ['make-a-game', 'make-an-app', 'change-it', 'oops-go-back', 'play-it',
    'my-creations', 'about-me', 'teach-and-check', 'build-my-arcade', 'put-it-online'];
  const files = names.map(name => name + '/SKILL.md').concat([
    'teach-and-check/concept-cards.json', 'teach-and-check/reference/judging-and-safety.md',
    'about-me/for-grownups-template.html', 'build-my-arcade/reference/arcade-conventions.md'
  ]);
  stat(path.join(root, guide));
  for (const file of files) {
    const info = stat(path.join(root, guide, file));
    if (!info?.isFile() || !info.size) throw new Error('Missing recipe: ' + file);
  }
}

function seed(root, instructions) {
  // A stopped first run may resume only with the same setup ID and identical files.
  const pending = path.join(root, '.jacked-kids-setup');
  if (!stat(pending) && fs.readdirSync(root).length) {
    throw new Error('Choose a new or empty folder. Existing files were left alone.');
  }
  if (!stat(pending)) fs.writeFileSync(pending, randomUUID(), { flag: 'wx' });
  const saveId = fs.readFileSync(pending, 'utf8');
  if (!/^[0-9a-f-]{36}$/.test(saveId)) throw new Error('Invalid setup ID.');
  const write = (name, data) => {
    const dest = path.join(root, name);
    let dir = root;
    for (const part of name.split('/').slice(0, -1)) {
      dir = path.join(dir, part);
      if (!stat(dir)) fs.mkdirSync(dir);
    }
    if (stat(dest) && fs.readFileSync(dest).equals(Buffer.from(data))) return;
    fs.writeFileSync(dest, data, { flag: 'wx' });
  };
  function copy(src, name) {
    if (stat(src).isDirectory()) {
      for (const child of fs.readdirSync(src)) copy(path.join(src, child), name + '/' + child);
    } else {
      write(name, fs.readFileSync(src));
    }
  }
  copy(path.join(templates, 'gitignore'), '.gitignore');
  // Siblings can use the same preview origin. Keep their saves distinct.
  const config = fs.readFileSync(path.join(templates, 'arcade.config.js'), 'utf8');
  write('arcade.config.js', config + '\nwindow.ARCADE.saveId = "' + saveId + '";\n');
  for (const name of ['index.html', 'assets', 'games', 'apps', 'dev-server.js', 'public-file.js']) {
    copy(path.join(templates, name), name);
  }
  // Keep references, concept cards and templates alongside their recipes.
  copy(path.join(plugin, 'skills'), guide);
  checkGuide(root);
  const hashes = Object.fromEntries(entrypoints.map(name => [name, digest(instructions[name])]));
  write(receipt, JSON.stringify({ format: 1, hashes }, null, 2) + '\n');
  fs.unlinkSync(pending);
}

function run(command, folder) {
  const root = path.resolve(folder);
  if (!stat(root)) {
    if (command !== 'on') throw new Error('No such folder: ' + root);
    fs.mkdirSync(root, { recursive: true });
  }
  stat(path.join(root, '.jacked-kids-kit'));
  const manifest = path.join(root, receipt);
  const instructions = command === 'on' ? rules() : null;
  if (!stat(manifest)) {
    if (command !== 'on') throw new Error('This folder has no Jacked Kids installation.');
    const relative = path.relative(fs.realpathSync(plugin), fs.realpathSync(root));
    if (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..') {
      throw new Error('Choose a folder outside the plugin.');
    }
    seed(root, instructions);
  }

  const { format, hashes } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (format !== 1 || !hashes) throw new Error('Unrecognized Jacked Kids installation.');
  const present = [];
  for (const name of entrypoints) {
    const file = path.join(root, name);
    if (!stat(file)) continue;
    const bytes = fs.readFileSync(file);
    if (!bytes.toString().startsWith('<!-- Managed by jacked-kids.') || digest(bytes) !== hashes[name]) {
      throw new Error(name + ' was edited or replaced. Save your changes elsewhere and move this file out of the folder before retrying. Buddy may still be active.');
    }
    present.push(name);
  }
  if (command === 'on' || (command === 'status' && present.length)) checkGuide(root);
  if (command === 'off') {
    for (const name of present) fs.unlinkSync(path.join(root, name));
    present.length = 0;
  } else if (command === 'on') {
    if (entrypoints.some(name => digest(instructions[name]) !== hashes[name])) {
      throw new Error('Use the original installer for this arcade or create a new folder with this version.');
    }
    for (const name of entrypoints) {
      if (!present.includes(name)) {
        fs.writeFileSync(path.join(root, name), instructions[name], { flag: 'wx' });
        present.push(name);
      }
    }
  }
  const state = !present.length ? 'OFF' : present.length === entrypoints.length ? 'ON' : 'INCOMPLETE';

  if (state === 'INCOMPLETE') throw new Error('INCOMPLETE. Run on or off again to finish switching.');
  console.log('Jacked Kids project ' + state + ' in ' + root);
  if (state === 'ON') {
    console.log('Codex, Grok Build and Antigravity use AGENTS.md. Claude Code imports it from CLAUDE.md.');
    console.log('Review any workspace trust prompt with a grown-up. Untrusted folders can skip these rules.');
    console.log('Open this folder in a new chat and say "Hi buddy!" Open index.html to play.');
  }
  console.log('Changes apply to new chats only. Any global Claude plugin or notes are separate. See README for cleanup.');
}

const [command, folder, ...extra] = process.argv.slice(2);
if (!['on', 'off', 'status'].includes(command) || !folder?.trim() || extra.length) {
  console.log('Usage: node jacked-kids.cjs <on|off|status> <arcade-folder>');
  process.exitCode = command === '--help' ? 0 : 1;
} else {
  try { run(command, folder); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
