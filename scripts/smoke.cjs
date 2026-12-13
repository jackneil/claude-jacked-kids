// Run with Electron. No account, global assistant settings or real project needed.
const { app, BrowserWindow, dialog, shell, Tray } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: pause } = require('node:timers/promises');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'kids-ui-')));
app.setPath('userData', root);
const project = path.join(root, "Jo's games & apps");
const screenshots = process.env.KIDS_SCREENSHOTS;
let menu, opened;
const original = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (value) {
  menu = value;
  return original.call(this, value);
};
dialog.showSaveDialog = async () => ({ canceled: false, filePath: project });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(root, 'Second')] });
shell.openPath = async file => { opened = file; return ''; };
dialog.showErrorBox = (title, error) => { console.error(title, error); app.exit(1); };
const timeout = setTimeout(() => { console.error('UI timeout'); app.exit(1); }, 30000);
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
      win.close();
      await pause(200);
      assert.ok(!win.isDestroyed() && !win.isVisible());
      menu.items[0].click();
      assert.ok(BrowserWindow.getAllWindows()[0].isVisible());
      console.log('PASS: onboarding, project switches, learning, gallery, four assistant buttons, on/off and tray.');
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../desktop/main.cjs');
