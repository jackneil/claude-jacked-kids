const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

const tools = [
  { id: 'codex', name: 'Codex', local: 'Programs/OpenAI/Codex/bin' },
  { id: 'claude', name: 'Claude Code', local: 'Programs/claude' },
  { id: 'grok', name: 'Grok Build', local: 'Programs/grok' },
  { id: 'agy', name: 'Antigravity', local: 'agy/bin' }
];

// Desktop shortcuts often inherit a smaller PATH than an interactive shell.
// Search trusted install locations, never the arcade or a relative PATH entry.
function locate(id, folder, home = os.homedir(), env = process.env) {
  const tool = tools.find(item => item.id === id);
  if (!tool) throw new Error('Unknown assistant.');
  const windows = process.platform === 'win32';
  const dirs = [path.join(home, '.local/bin'), path.join(home, '.' + id, 'bin')];
  if (windows) {
    dirs.push(path.join(env.LOCALAPPDATA || path.join(home, 'AppData/Local'), tool.local),
      path.join(env.APPDATA || path.join(home, 'AppData/Roaming'), 'npm'));
  } else {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
    if (id === 'codex') dirs.push('/Applications/Codex.app/Contents/Resources');
    const nvm = path.join(home, '.nvm/versions/node');
    try {
      for (const version of fs.readdirSync(nvm).sort().reverse()) dirs.push(path.join(nvm, version, 'bin'));
    } catch { /* Optional Node version manager. */ }
  }
  dirs.push(...(env.PATH || '').split(path.delimiter));
  for (const directory of new Set(dirs)) {
    if (!path.isAbsolute(directory) || /^[\\/]{2}/.test(directory)) continue;
    for (const suffix of windows ? ['.exe', '.cmd'] : ['']) {
      const candidate = path.join(directory, id + suffix);
      try {
        if (!fs.statSync(candidate).isFile()) continue;
        if (folder) {
          const relative = path.relative(folder, fs.realpathSync.native(candidate));
          if (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..') continue;
        }
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch { /* Try the next install location. */ }
    }
  }
}

function detect(folder) {
  return tools.map(({ id, name }) => ({ id, name, available: Boolean(locate(id, folder)) }));
}

function launch(id, folder) {
  const file = locate(id, folder);
  if (!file) throw new Error('Install this assistant and sign in, then refresh the dashboard.');
  // Only constant shell code. Paths travel as data, including apostrophes and spaces.
  let child;
  if (process.platform === 'win32') {
    const shell = path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    child = spawn(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
      'Start-Process -FilePath $env:JACKED_KIDS_CLI -WorkingDirectory $env:JACKED_KIDS_FOLDER -WindowStyle Normal -ErrorAction Stop'],
    { windowsHide: true, stdio: 'ignore', env: { ...process.env, JACKED_KIDS_CLI: file, JACKED_KIDS_FOLDER: folder } });
  } else if (process.platform === 'darwin') {
    const script = [
      'on run argv',
      'set cmd to "cd " & quoted form of (item 1 of argv) & " && " & quoted form of (item 2 of argv)',
      'tell application "Terminal"',
      'activate',
      'do script cmd',
      'end tell',
      'end run'
    ].join('\n');
    child = spawn('/usr/bin/osascript', ['-e', script, folder, file], { stdio: 'ignore' });
  } else {
    child = spawn('x-terminal-emulator', ['-e', file], { cwd: folder, detached: true, stdio: 'ignore' });
  }
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    if (process.platform === 'darwin' || process.platform === 'win32') {
      child.once('exit', code => code === 0 ? resolve() : reject(new Error('Could not open a terminal. Open the assistant directly in this project folder.')));
    } else {
      child.once('spawn', () => { child.unref(); resolve(); });
    }
  });
}
module.exports = { detect, launch, locate };
