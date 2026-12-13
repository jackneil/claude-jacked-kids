const path = require('node:path');
const { readJson, saveJson } = require('../jacked-kids.cjs');

function updates({ updater, dataDir, changed }) {
  const settings = path.join(dataDir, 'updates.json');
  const state = { automatic: readJson(settings)?.automatic !== false, busy: false,
    ready: false, message: updater ? 'Ready to check for updates' : 'Updates are available in the installed app' };
  function report(message, busy = false, ready = false) {
    Object.assign(state, { message, busy, ready });
    changed();
  }
  function failed() {
    report('Could not get updates. Check your connection or try again later.');
  }
  if (updater) {
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = false;
    updater.allowDowngrade = false;
    updater.allowPrerelease = false;
    updater.on('error', failed);
    updater.on('update-available', info => report('Downloading version ' + info.version, true));
    updater.on('update-not-available', () => report('You have the latest version'));
    updater.on('update-downloaded', info => report('Version ' + info.version + ' is ready', false, true));
  }
  async function check() {
    if (!updater || state.busy || state.ready) return;
    report('Checking for updates', true);
    try {
      const result = await updater.checkForUpdates();
      if (!result) return failed();
      await result.downloadPromise;
    } catch { failed(); }
  }
  function automatic(value) {
    if (typeof value !== 'boolean') throw new Error('Choose whether to check automatically.');
    saveJson(settings, { automatic: value });
    state.automatic = value;
    if (value) void check();
  }
  function install() {
    if (!state.ready || !updater) throw new Error('No update is ready.');
    report('Preparing to restart', true);
    try { updater.quitAndInstall(false, true); }
    catch (error) { failed(); throw error; }
  }
  return { state, check, automatic, install };
}
module.exports = { updates };
