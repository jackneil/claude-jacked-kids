const { app, BrowserWindow, Menu, Tray, ipcMain, dialog, shell, nativeImage, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createFamily } = require('./family.cjs');
const assistants = require('./assistants.cjs');
const { updates } = require('./updates.cjs');
const { createAccounts } = require('./accounts.cjs');
const { showAccounts, closeAccounts } = require('./accounts-window.cjs');

const page = pathToFileURL(path.join(__dirname, 'ui/index.html')).href;
let window, tray, icon, family, releases, accounts, defaultDir;
let quitting = false;

function show() {
  if (!window || window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function changed() {
  if (window && !window.isDestroyed()) window.webContents.send('changed');
}

function snapshot() {
  const data = family.snapshot();
  const current = data.current;
  const title = current ? current.name + ' · ' + (current.state === 'error' ? 'Check folder' : 'Buddy ' + current.state) : 'Choose a project';
  tray.setToolTip('Jacked Kids · ' + title);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Jacked Kids', click: show },
    { label: 'Accounts and usage', click: () => trayAction('accounts') },
    { type: 'separator' },
    { label: title.replaceAll('&', '&&'), enabled: false },
    { label: 'Open creations', enabled: !!current, click: () => trayAction('hub') },
    { label: current?.state === 'off' ? 'Turn buddy on' : 'Turn buddy off',
      enabled: !!current, click: () => trayAction('buddy', current?.state === 'off') },
    { type: 'separator' },
    { label: 'Quit Jacked Kids', click: () => app.quit() }
  ]));
  return { ...data, assistants: assistants.detect(current?.folder, accounts.providers), version: app.getVersion(),
    updates: releases.state, accounts: accounts.state };
}

// Starting or downloading takes a while, so the dashboard follows accounts.state instead of waiting.
async function openAccounts(setup) {
  const port = await (setup ? accounts.setup() : accounts.open());
  if (port) showAccounts(port, icon);
  // The tray can ask while the dashboard is hidden. It explains what to do next.
  else show();
}

async function trayAction(action, value) {
  try {
    await run(action, value);
    changed();
  } catch (err) {
    show();
    dialog.showErrorBox('Jacked Kids', err.message);
  }
}

async function choose(create) {
  if (create) {
    const result = await dialog.showSaveDialog(window, {
      title: 'Name a new project folder', buttonLabel: 'Create project',
      defaultPath: defaultDir, properties: ['createDirectory', 'showOverwriteConfirmation']
    });
    if (!result.canceled) {
      if (!result.filePath) throw new Error('Choose a project name.');
      family.add(result.filePath);
    }
  } else {
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose an existing Jacked Kids project or an empty folder',
      properties: ['openDirectory', 'createDirectory']
    });
    if (!result.canceled) family.add(result.filePaths[0]);
  }
}

async function run(action, value) {
  switch (action) {
    case 'refresh': void accounts.refresh(); break;
    case 'create': await choose(true); break;
    case 'add': await choose(false); break;
    case 'select': family.select(value); break;
    case 'buddy': family.setBuddy(value); break;
    case 'learning': family.setLearning(value); break;
    case 'hub':
    case 'folder': {
      // Never load a child's HTML into the privileged app window.
      const error = await shell.openPath(family.pathFor(action));
      if (error) throw new Error(error);
      break;
    }
    case 'launch':
      if (family.snapshot().current?.state !== 'on') throw new Error('Turn on the buddy first.');
      await assistants.launch(value, family.pathFor('folder'), accounts.providers);
      break;
    case 'accounts': void openAccounts(false); break;
    case 'accounts-setup': void openAccounts(true); break;
    case 'automatic':
      releases.automatic(value);
      if (value) void accounts.update();
      break;
    case 'check':
      void releases.check();
      void accounts.update();
      break;
    case 'update': releases.install(); break;
    default: throw new Error('Unknown dashboard action.');
  }
  return snapshot();
}

function start() {
  const dataDir = app.getPath('userData');
  defaultDir = path.join(app.getPath('documents'), 'My Creations');
  family = createFamily({ dataDir, defaultDir });
  releases = updates({ dataDir, changed,
    updater: app.isPackaged ? require('electron-updater').autoUpdater : null });
  accounts = createAccounts({ dataDir, changed, left: closeAccounts, folders: family.folders });

  icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
  tray = new Tray(icon.resize({ width: process.platform === 'darwin' ? 18 : 24 }));
  if (process.platform !== 'darwin') tray.on('click', show);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  window = new BrowserWindow({
    title: 'Jacked Kids', icon, width: 1040, height: 810, minWidth: 760, minHeight: 620,
    backgroundColor: '#fffaf0', show: false, autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  ipcMain.handle('kids', async (event, action, value) => {
    if (event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== page) {
      return { error: 'Only the dashboard can make changes.' };
    }
    try { return { snapshot: await run(action, value) }; }
    catch (error) { return { error: error.message }; }
  });
  window.on('close', event => {
    if (!quitting) { event.preventDefault(); window.hide(); }
  });
  window.on('focus', changed);
  window.once('ready-to-show', show);
  window.loadURL(page).catch(error => dialog.showErrorBox('Jacked Kids', error.message));
  function check() {
    if (!releases.state.automatic) return;
    void releases.check();
    void accounts.update();
  }
  check();
  setInterval(check, 12 * 60 * 60 * 1000).unref();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', show);
  app.on('activate', show);
  // A native update may still fail after quitAndInstall returns.
  require('electron').autoUpdater.on('before-quit-for-update', () => { quitting = true; });
  app.on('before-quit', () => {
    quitting = true;
    accounts?.stop();
  });
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox('Jacked Kids could not start', error.message);
    app.quit();
  });
}
