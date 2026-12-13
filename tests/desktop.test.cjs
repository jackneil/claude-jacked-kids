const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { locate } = require('../desktop/assistants.cjs');
const { updates } = require('../desktop/updates.cjs');

function scratch(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a project executable cannot be selected as the assistant', t => {
  const home = scratch(t);
  const folder = path.join(home, "Pat's games & apps");
  const bin = path.join(home, 'tools');
  const name = process.platform === 'win32' ? 'grok.exe' : 'grok';
  for (const dir of [folder, bin]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, name), 'fixture', { mode: 0o755 });
  }
  const env = { PATH: ['.', folder, bin].join(path.delimiter) };
  assert.equal(locate('grok', folder, home, env), path.join(bin, name));
  assert.throws(() => locate('unknown', folder, home, env), /Unknown assistant/);
});

test('update failures allow retry, the opt-out persists and install requires a ready download', async t => {
  const dataDir = scratch(t);
  const updater = new EventEmitter();
  let installed = 0;
  updater.quitAndInstall = () => installed++;
  const options = { updater, dataDir, changed() {} };
  const control = updates(options);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowDowngrade, false);
  control.automatic(false);
  assert.equal(updates({ ...options, updater: null }).state.automatic, false);
  updater.checkForUpdates = async () => { throw new Error('offline'); };
  await control.check();
  assert.equal(control.state.busy, false);
  assert.throws(() => control.install(), /No update/);
  updater.checkForUpdates = async () => {
    updater.emit('update-available', { version: '2.0.0' });
    return { downloadPromise: Promise.resolve().then(() => updater.emit('update-downloaded', { version: '2.0.0' })) };
  };
  await control.check();
  assert.equal(control.state.ready, true);
  assert.equal(installed, 0);
  control.install();
  assert.equal(installed, 1);
  assert.equal(control.state.busy, true);
  assert.throws(() => control.install(), /No update/);
  updater.emit('error', new Error('native installer failed'));
  assert.equal(control.state.busy, false);
  await control.check();
  assert.equal(control.state.ready, true);
});
