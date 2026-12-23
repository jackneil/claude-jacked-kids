const { BrowserWindow, dialog, session, shell } = require('electron');

let window, origin;

// Another program serves this page. It gets no preload, so it can never reach the
// dashboard's controls, and its storage disappears when the app quits.
function showAccounts(port, icon) {
  const home = 'http://127.0.0.1:' + port;
  if (window && !window.isDestroyed()) {
    if (origin === home) {
      if (window.isMinimized()) window.restore();
      window.show();
      window.focus();
      return;
    }
    window.destroy();
  }
  origin = home;
  const own = url => URL.parse(url)?.origin === home;
  const store = session.fromPartition('accounts');
  // The page has copy buttons for sign-in codes.
  const allow = (permission, from) => permission === 'clipboard-sanitized-write' && own(from);
  store.setPermissionCheckHandler((_contents, permission, from) => allow(permission, from));
  store.setPermissionRequestHandler((_contents, permission, callback, details) => callback(allow(permission, details.requestingUrl)));
  // The session outlives each window, so listen once.
  if (!store.listenerCount('will-download')) store.on('will-download', event => event.preventDefault());

  const view = window = new BrowserWindow({
    title: 'Jacked Kids | Accounts and usage', icon, width: 1180, height: 860, minWidth: 760, minHeight: 620,
    backgroundColor: '#0f172a', autoHideMenuBar: true,
    webPreferences: { partition: 'accounts', nodeIntegration: false, contextIsolation: true, sandbox: true }
  });
  function load(url) {
    view.loadURL(url).catch(error => {
      // A newer navigation replaced this one, or the window was closed.
      if (error.code === 'ERR_ABORTED' || view.isDestroyed()) return;
      view.destroy();
      dialog.showErrorBox('Jacked Kids', 'The accounts page did not load. Open it again from the dashboard.');
    });
  }
  function stay(event) {
    if (!own(event.url)) event.preventDefault();
  }
  view.on('page-title-updated', event => event.preventDefault());
  view.webContents.on('will-navigate', stay);
  view.webContents.on('will-redirect', stay);
  // The page cannot hold its window open, or Quit would stop working.
  view.webContents.on('will-prevent-unload', event => event.preventDefault());
  // Electron does not say if a person opened a link, so note their last click or key press.
  // Each one opens the browser once at most.
  let pressed = 0;
  view.webContents.on('input-event', (_event, { type }) => {
    if (['mouseDown', 'rawKeyDown', 'keyDown', 'gestureTap'].includes(type)) pressed = Date.now();
  });
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (own(url)) load(url);
    else if (URL.parse(url)?.protocol === 'https:' && Date.now() - pressed < 5000) {
      pressed = 0;
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  load(home + '/#accounts');
}

function closeAccounts() {
  if (window && !window.isDestroyed()) window.destroy();
}
module.exports = { showAccounts, closeAccounts };
