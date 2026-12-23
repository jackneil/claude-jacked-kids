// Run with Electron. No account, global assistant settings or real project needed.
const { app, BrowserWindow, dialog, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { setTimeout: pause } = require('node:timers/promises');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kids-ui-')));
app.setPath('userData', root);
const project = path.join(root, "Jo's games & apps");
const screenshots = process.env.KIDS_SCREENSHOTS;
let menu, opened, external;
const original = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (value) {
  menu = value;
  return original.call(this, value);
};
dialog.showSaveDialog = async () => ({ canceled: false, filePath: project });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(root, 'Second')] });
shell.openPath = async file => { opened = file; return ''; };
shell.openExternal = async url => { external = url; };
dialog.showErrorBox = (title, error) => { console.error(title, error); app.exit(1); };

// Accounts get a pretend computer: no real Jacked, port 8321 or download is ever touched.
// The pretend engine appears when its file does and serves this small page.
const jacked = path.join(root, 'jacked');
const provider = { id: 'new-tool', name: 'New Tool', bin: 'new-tool' };
const site = http.createServer((request, response) => {
  if (request.url === '/leave') return response.writeHead(302, { Location: site.other }).end();
  const json = { '/api/health': { status: 'ok' }, '/api/providers': { providers: [provider] } }[request.url];
  response.setHeader('Content-Type', json ? 'application/json' : 'text/html');
  response.end(json ? JSON.stringify(json) : '<!doctype html><title>Jacked</title>'
    + '<a href="https://example.com/" target="_blank" style="position: fixed; inset: 0">Pretend accounts</a>');
});
let running;
const engine = require('../desktop/accounts.cjs');
const { createAccounts } = engine;
let goOffline = null;
engine.createAccounts = options => createAccounts({ ...options, installed: [jacked], platform: 'darwin', arch: 'arm64',
  fetch(url, init) {
    if (url.startsWith(site.origin + '/')) return fetch(url, init);
    // Setup waits here until the check has seen it.
    if (url.endsWith('/releases/latest')) return new Promise((_, reject) => { goOffline = () => reject(new Error('offline')); });
    return Promise.reject(new Error('offline'));
  },
  execute: () => Promise.reject(new Error('no tools in the smoke check')),
  spawn(file, args) {
    assert.equal(file, jacked);
    const port = Number(args.at(-1));
    Object.assign(site, { origin: 'http://127.0.0.1:' + port, other: 'http://localhost:' + port + '/' }).listen(port, '127.0.0.1');
    running = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill() {} });
    running.stdout.write(JSON.stringify({ jacked_hosted: 'starting', port }) + '\n');
    return running;
  }
});
const timeout = setTimeout(() => { console.error('UI timeout'); app.exit(1); }, 60000);
app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    async function wait(condition) {
      for (let i = 0; i < 80; i++) {
        if (await js(condition)) return;
        await pause(60);
      }
      throw new Error(condition + ' failed: ' + await js('document.body.innerText'));
    }
    async function capture(name) {
      if (!screenshots) return;
      fs.mkdirSync(screenshots, { recursive: true });
      await pause(600);
      const debug = win.webContents.debugger;
      debug.attach();
      const image = await debug.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      debug.detach();
      fs.writeFileSync(path.join(screenshots, name + '.png'), Buffer.from(image.data, 'base64'));
    }
    try {
      await wait("!document.querySelector('#welcome').hidden && document.querySelector('#loading').hidden");
      await capture('welcome');
      assert.equal(await js("document.querySelector('#accounts-open').textContent"), 'Open accounts');
      await js("document.querySelector('#accounts-open').focus(); document.querySelector('#accounts-open').click()");
      await wait("document.querySelector('#accounts-open').textContent === 'Set up accounts'");
      assert.match(await js("document.querySelector('#accounts-info').innerText"), /130 MB once/);
      // "Set up accounts" and the "Try again" after it both start the download.
      for (let tries = 0; tries < 2; tries++) {
        assert.equal(goOffline, null);
        await js("document.querySelector('#accounts-open').click()");
        await wait("document.querySelector('#accounts-open').textContent === 'Downloading...'");
        await capture('accounts-setup');
        goOffline();
        goOffline = null;
        await wait("document.querySelector('#accounts-open').textContent === 'Try again'");
        assert.equal(await js('document.activeElement.id'), 'accounts-open');
        assert.match(await js("document.querySelector('#accounts-info').innerText"), /could not be downloaded/);
      }
      assert.equal(BrowserWindow.getAllWindows().length, 1);
      await js("document.querySelector('[data-action=refresh]').click(); document.querySelector('[data-action=create]').click()");
      await wait("document.querySelector('#mode').textContent === 'On'");
      assert.equal(await js("document.querySelectorAll('[data-assistant]').length"), 4);
      await js("document.querySelector('[value=light]').click()");
      await wait("document.querySelector('#status').textContent.includes('saved')");
      const cardPath = path.join(project, '.jacked-kids/player-card.json');
      const card = JSON.parse(fs.readFileSync(cardPath));
      assert.equal(card.grownups.strictness, 'light');
      card.learning.wall.push({ conceptId: 'loop', kidName: 'Do it again' });
      fs.writeFileSync(cardPath, JSON.stringify(card));
      await js("document.querySelector('[data-action=refresh]').click()");
      await wait("document.querySelector('#points').textContent === '10 Brain Points'");
      await capture('dashboard');
      await js("document.querySelector('[data-action=hub]').click()");
      await wait("document.body.getAttribute('aria-busy') !== 'true'");
      assert.equal(opened, path.join(project, 'index.html'));
      await js("document.querySelector('#buddy').click()");
      await wait("document.querySelector('#mode').textContent === 'Off'");
      assert.ok(!fs.existsSync(path.join(project, 'AGENTS.md')));
      menu.items.find(item => item.label === 'Turn buddy on').click();
      await wait("document.querySelector('#mode').textContent === 'On'");
      assert.ok(fs.existsSync(path.join(project, 'AGENTS.md')));
      await js("document.querySelector('[data-action=add]').click()");
      await wait("document.querySelector('#name').textContent === 'Second'");
      assert.equal(await js("document.querySelector('#points').textContent"), '0 Brain Points');

      fs.writeFileSync(jacked, 'fixture');
      menu.items.find(item => item.label === 'Accounts and usage').click();
      await wait("document.querySelector('#assistants').innerText.includes('New Tool')");
      assert.equal(await js("document.querySelector('#accounts-open').textContent"), 'Open accounts');
      const accountsWindow = () => BrowserWindow.getAllWindows().find(item => item !== win);
      const view = accountsWindow();
      const inView = code => view.webContents.executeJavaScript(code, true);
      while (view.webContents.isLoading()) await pause(60);
      assert.equal(view.getTitle(), 'Jacked Kids | Accounts and usage');
      assert.equal(view.webContents.getURL(), site.origin + '/#accounts');
      assert.equal(await inView('typeof window.kids'), 'undefined');
      const ask = name => "navigator.permissions.query({ name: '" + name + "' }).then(result => result.state)";
      assert.equal(await inView(ask('clipboard-write')), 'granted');
      assert.equal(await inView(ask('geolocation')), 'denied');
      await inView("new Promise(done => document.body.append(Object.assign(document.createElement('iframe'), "
        + "{ allow: 'clipboard-write', src: '" + site.other + "', onload: done, hidden: true }))).then(() => 1)");
      assert.equal(await view.webContents.mainFrame.frames[0].executeJavaScript(ask('clipboard-write')), 'denied');
      for (const code of ["location.href = '" + site.other + "'", "location.href = '/leave'", "void open('" + site.other + "')"]) {
        await inView(code);
        await pause(300);
        assert.equal(view.webContents.getURL(), site.origin + '/#accounts');
      }
      await inView("void open('https://example.com/')");
      await pause(300);
      assert.equal(external, undefined);
      view.focus();
      for (const type of ['mouseDown', 'mouseUp']) view.webContents.sendInputEvent({ type, x: 50, y: 50, button: 'left', clickCount: 1 });
      for (let i = 0; i < 80 && !external; i++) await pause(60);
      assert.equal(external, 'https://example.com/');
      // Letting go of a key is not another press.
      external = undefined;
      view.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' });
      await pause(300);
      await inView("void open('https://example.com/')");
      await pause(300);
      assert.equal(external, undefined);
      await inView("void open('/panel')");
      await pause(300);
      assert.equal(view.webContents.getURL(), site.origin + '/panel');
      assert.equal(BrowserWindow.getAllWindows().length, 2);
      await inView("addEventListener('beforeunload', event => event.preventDefault())");
      view.close();
      await pause(200);
      assert.ok(view.isDestroyed());
      // An engine that stops takes its window along.
      menu.items.find(item => item.label === 'Accounts and usage').click();
      for (let i = 0; i < 80 && !accountsWindow(); i++) await pause(60);
      assert.ok(accountsWindow());
      running.emit('close', 0);
      assert.equal(accountsWindow(), undefined);
      win.close();
      await pause(200);
      assert.ok(!win.isDestroyed() && !win.isVisible());
      menu.items[0].click();
      assert.ok(BrowserWindow.getAllWindows()[0].isVisible());
      console.log('PASS: onboarding, project switches, learning, gallery, four assistant buttons, on/off, accounts and tray.');
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../desktop/main.cjs');
