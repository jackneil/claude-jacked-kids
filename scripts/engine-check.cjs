// The one check the pretend engine of the smoke test cannot make: press "Set up accounts"
// for real. It downloads the published Jacked, lets codesign judge it, starts it and reads
// the real dashboard inside the accounts window.
// Mac with Apple silicon only. Run it by hand: it needs the network and about 130 MB,
// and it fails while the latest Jacked release has no signed Mac build.
//
//   npm run engine-check
const { app, dialog, shell } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: pause } = require('node:timers/promises');

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  console.log('SKIP: the engine is downloaded on a Mac with Apple silicon only.');
  process.exit(0);
}

const work = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kids-engine-')));
// The engine keeps its accounts under the home folder. A throwaway one leaves this
// machine's own Jacked, if it has one, alone. The engine inherits it from this process.
process.env.HOME = path.join(work, 'home');
fs.mkdirSync(process.env.HOME);
app.setPath('userData', path.join(work, 'profile'));
// The engine must not inherit a token, so it leaves the environment here.
const token = process.env.GITHUB_TOKEN;
delete process.env.GITHUB_TOKEN;
const screenshots = process.env.KIDS_SCREENSHOTS;

dialog.showErrorBox = (title, error) => { console.error(title, error); app.exit(1); };
shell.openExternal = async () => {};

// The app tells a family only that the download failed. This check says where.
// Machines that share an address, like the runners, can be refused by the releases
// list. Only then is the question asked again with the token of the workflow.
async function traced(url, options) {
  const { host, origin, pathname } = new URL(url);
  if (host.startsWith('127.0.0.1')) return fetch(url, options);
  let response;
  try { response = await fetch(url, options); }
  catch (error) {
    console.log('  ' + origin + pathname + ' -> ' + (error.cause?.code || error.name));
    throw error;
  }
  console.log('  ' + origin + pathname + ' -> HTTP ' + response.status);
  if (token && host === 'api.github.com' && [403, 429].includes(response.status)) {
    console.log('  refused without a sign-in; asking again with the workflow token');
    await response.body?.cancel();
    response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: 'Bearer ' + token } });
    console.log('  ' + origin + pathname + ' -> HTTP ' + response.status);
  }
  return response;
}
const engine = require('../desktop/accounts.cjs');
const { createAccounts } = engine;
// No engine of this machine: the downloaded copy is the one under test.
engine.createAccounts = options => createAccounts({ ...options, installed: [], fetch: traced });

// Anything either window complains about fails the check.
const errors = [];
const windows = [];
app.on('browser-window-created', (_, created) => {
  windows.push(created);
  created.webContents.on('console-message', (event, level, message) => {
    if ([3, 'error'].includes(event.level ?? level)) errors.push(event.message ?? message);
  });
  created.webContents.on('did-fail-load', (_event, _code, reason, url, main) => {
    if (main) errors.push('did not load: ' + reason + ' ' + url);
  });
});

const timeout = setTimeout(() => { console.error('ENGINE_FAIL: timed out'); app.exit(1); }, 10 * 60 * 1000);
app.once('quit', () => {
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 }); }
  catch { /* The engine can hold its files for a few seconds more. */ }
});
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    const button = () => js("document.querySelector('#accounts-open').textContent");
    const info = () => js("document.querySelector('#accounts-info').innerText");
    async function until(read, wanted, limit) {
      for (const end = Date.now() + limit; Date.now() < end; await pause(200)) {
        if (await read() === wanted) return;
      }
      throw new Error('Waited for ' + JSON.stringify(wanted) + ', got ' + JSON.stringify(await read()));
    }
    try {
      await until(() => js("!document.querySelector('#welcome').hidden && document.querySelector('#loading').hidden"), true, 20000);
      await until(button, 'Open accounts', 5000);
      await js("document.querySelector('#accounts-open').click()");
      await until(button, 'Set up accounts', 20000);
      await js("document.querySelector('#accounts-open').click()");
      let view;
      for (const end = Date.now() + 8 * 60 * 1000; !(view = windows.find(item => item !== win)); await pause(500)) {
        if (await button() === 'Try again' || Date.now() > end) throw new Error('No accounts window: ' + await info());
      }
      const inView = code => view.webContents.executeJavaScript(code, true);
      while (view.webContents.isLoading()) await pause(100);
      assert.match(view.webContents.getURL(), /^http:\/\/127\.0\.0\.1:\d+\/#accounts$/);
      assert.equal(view.getTitle(), 'Jacked Kids | Accounts and usage');
      await until(() => inView("document.body.innerText.includes('No accounts connected')"), true, 30000);
      assert.equal(await inView("document.querySelector('[data-hosted=\"1\"]') !== null"), true);
      const version = await inView("fetch('/api/version').then(answer => answer.json())");
      assert.equal(version.hosted, true);
      const { providers } = await inView("fetch('/api/providers').then(answer => answer.json())");
      assert.deepEqual(providers.map(item => item.id).sort(), ['antigravity', 'claude', 'codex', 'grok']);
      assert.match(await info(), /running on this computer/);
      if (screenshots) {
        fs.mkdirSync(screenshots, { recursive: true });
        const debug = view.webContents.debugger;
        debug.attach();
        const image = await debug.sendCommand('Page.captureScreenshot', { format: 'png' });
        debug.detach();
        fs.writeFileSync(path.join(screenshots, 'real-accounts.png'), Buffer.from(image.data, 'base64'));
      }
      // Late complaints count too.
      await pause(2000);
      assert.deepEqual(errors, []);
      // Switching and adding accounts are writes, and the engine refuses a write it takes
      // for a remote one with 403. One for an account that cannot exist must get past
      // that to "no such account". It comes last, because the browser logs a 404 as an error.
      const write = await inView("fetch('/api/auth/accounts/999999999', { method: 'PATCH', "
        + "headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: true }) })"
        + ".then(async answer => answer.status + ' ' + await answer.text())");
      assert.match(write, /^404 .*No account with id=999999999/);
      console.log('ENGINE_OK: Jacked ' + version.current + ' downloaded, passed codesign, and its real dashboard opened in the '
        + 'accounts window at ' + view.webContents.getURL() + ' with no errors. A write from the window reached the accounts.');
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      console.error('ENGINE_FAIL: ' + await button().catch(() => '') + ': ' + await info().catch(() => ''));
      console.error(error);
      if (errors.length) console.error(errors);
      app.exit(1);
    }
  });
});
require('../desktop/main.cjs');
