const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const childProcess = require('node:child_process');
const { createHash } = require('node:crypto');
const { createInterface } = require('node:readline');
const { pipeline } = require('node:stream/promises');
const { setTimeout: pause } = require('node:timers/promises');
const { promisify } = require('node:util');
const { readJson, saveJson } = require('../jacked-kids.cjs');
const { inside } = require('./assistants.cjs');

// Accounts and sign-ins stay in Jacked. This file only finds, downloads, starts and stops it.
const servicePort = 8321;
const startLimit = 30 * 1000;
// The engine ends itself 10 seconds after its input closes.
const stopLimit = 12 * 1000;
const downloadLimit = 400 * 1024 * 1024;
const latest = 'https://api.github.com/repos/jackneil/claude-jacked/releases/latest';
const releases = 'https://github.com/jackneil/claude-jacked/releases/download/';
const hosts = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const agent = { 'User-Agent': 'jacked-kids' };
// Only a build that can be checked whole is downloaded. Nothing signs every file of the
// Windows archive yet, so there parents install Jacked themselves.
const downloads = { 'darwin-arm64': 'Jacked-macos-arm64.dmg' };
const sumsName = 'SHA256SUMS.txt';

// Checksums travel with the download, so they only catch damage. codesign seals the whole
// app bundle, so passing these rules shows that every file in it is ours and unchanged.
// It reads a requirement without the leading = as a file name.
const team = 'anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] exists and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "H8935EWUM5"';
const appRule = '=identifier "ai.hank.jacked" and ' + team;
const imageRule = '=' + team;

const messages = {
  idle: 'Opens in its own window.',
  starting: 'Starting Jacked. This can take a moment.',
  ready: 'Jacked is running on this computer.',
  missing: 'Jacked is not on this computer yet. Setup downloads about 130 MB once.',
  old: 'This computer needs a newer Jacked. Setup downloads about 130 MB once.',
  broken: 'The Jacked on this computer did not start. Setup downloads a fresh copy, about 130 MB.',
  downloading: 'Downloading Jacked. This can take a few minutes.',
  unsupported: 'Accounts need the Jacked app. Install or update it from github.com/jackneil/claude-jacked, then try again.',
  failed: 'Accounts could not open. Try again, or restart Jacked Kids.',
  offline: 'Jacked could not be downloaded. Check your connection and try again.',
  damaged: 'The Jacked download was damaged and has been deleted. Try again.',
  unpack: 'Jacked could not be unpacked. Check for free disk space and try again.',
  unsigned: 'A signed Jacked build for this app is not published yet. Try again later.',
  elsewhere: 'Another copy of Jacked is using the accounts. Close it, then try again.'
};

// Only a Notice reaches the dashboard. Other errors can carry paths and user names.
class Notice extends Error {}

const execFile = promisify(childProcess.execFile);
const runTool = (file, args, options) => execFile(file, args, { windowsHide: true, timeout: 10 * 60 * 1000, ...options });
const remove = target => fs.promises.rm(target, { recursive: true, force: true, maxRetries: 3 });
const validPort = port => Number.isInteger(port) && port > 0 && port < 65536;
const bundleOf = file => file.match(/^.*?\.app(?=[\\/]Contents[\\/])/)?.[0];

async function* read(response, limit) {
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('The answer is too large.');
    yield chunk;
  }
}

function newer(version, than) {
  const [a, b] = [version, than].map(value => value.split('.').map(Number));
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] || 0) - (b[i] || 0);
    if (difference) return difference > 0;
  }
  return false;
}

function installedEngines(platform, home, env) {
  if (platform === 'win32') {
    return [path.join(env.LOCALAPPDATA || path.join(home, 'AppData/Local'), 'Jacked/bin/jacked.exe'),
      path.join(home, '.local/bin/jacked.exe')];
  }
  const app = 'Applications/Jacked.app/Contents/MacOS/jacked';
  return [...(platform === 'darwin' ? ['/' + app, path.join(home, app)] : []), path.join(home, '.local/bin/jacked')];
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer().once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function createAccounts({ dataDir, changed, left = () => {}, folders = () => [], platform = process.platform, arch = process.arch,
  env = process.env, installed = installedEngines(platform, os.homedir(), env),
  fetch = globalThis.fetch, spawn = childProcess.spawn, execute = runTool }) {
  const root = path.join(dataDir, 'engine');
  const record = path.join(root, 'engine.json');
  const asset = downloads[platform + '-' + arch];
  const copy = path.join(root, 'Jacked.app');
  const staging = copy + '.staging';
  const managed = asset && path.join(copy, 'Contents/MacOS/jacked');
  // setup tells the dashboard which action its button runs: the download, or only a start.
  const state = { state: 'idle', message: messages.idle, port: null, setup: false, managed: usable(managed) };
  let hosted = null, task = null, installing = null, providers, asking = false, broken = false;

  function report(name, message = messages[name], port = null, setup = name === 'missing') {
    const leaving = state.state === 'ready' && name !== 'ready';
    if (leaving) providers = undefined;
    Object.assign(state, { state: name, message, port, setup, managed: usable(managed) });
    // Any program could take the port next, so no window may stay on it.
    if (leaving) left();
    changed();
  }
  function lost() {
    if (state.state === 'ready') report('idle');
  }

  // A project can hold anything a child or an assistant put there, so an engine that
  // resolves into one is never started.
  function usable(file) {
    try {
      const real = fs.realpathSync.native(file);
      return path.isAbsolute(file) && fs.statSync(real).isFile() && !folders().some(folder => inside(folder, real));
    } catch { return false; }
  }

  function saved() {
    try { return readJson(record) || {}; }
    catch { return {}; }
  }

  // A checked copy that the next start moves into place.
  const waiting = () => Boolean(saved().staged) && fs.existsSync(staging);

  async function get(port, route, timeout = 2000) {
    const response = await fetch('http://127.0.0.1:' + port + route,
      { redirect: 'error', signal: AbortSignal.timeout(timeout) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return JSON.parse(Buffer.concat(await Array.fromAsync(read(response, 64 * 1024))).toString());
  }
  async function healthy(port, timeout) {
    try { return (await get(port, '/api/health', timeout)).status === 'ok'; }
    catch { return false; }
  }
  // One slow answer must not close a window in the middle of a sign-in.
  async function stillThere(port) {
    if (await healthy(port, 5000)) return true;
    await pause(500);
    return healthy(port, 5000);
  }
  async function serviceRunning() {
    if (!await healthy(servicePort, 1500)) return false;
    // This answer can wait on the network while Jacked looks for its own update.
    try { return typeof (await get(servicePort, '/api/version', 8000)).current === 'string'; }
    catch { return false; }
  }
  async function answers(port, alive = () => true) {
    for (const end = Date.now() + startLimit; alive() && Date.now() < end; await pause(250)) {
      if (await healthy(port)) return true;
    }
    return false;
  }

  // Closing its input asks the engine to leave. Ending it at once could lose a sign-in
  // that is being renewed. When the app quits, the closed pipe is enough on its own.
  // Resolves when the engine is gone, because its successor needs the accounts and files.
  function stop() {
    if (!hosted) return;
    const { child } = hosted;
    hosted = null;
    lost();
    child.stdin.end();
    if ((child.exitCode ?? child.signalCode) != null) return;
    return new Promise(resolve => {
      const late = setTimeout(() => { child.kill(); resolve(); }, stopLimit).unref();
      child.once('exit', () => { clearTimeout(late); resolve(); });
    });
  }

  const codesign = (args, options) => execute('/usr/bin/codesign', ['--verify', ...args], options);
  async function verify(app, options) {
    await codesign(['--deep', '--strict', app], options);
    await codesign(['-R', appRule, app], options);
  }

  // One try on one port. Returns the port to open, or why this engine has none.
  async function start(file, port) {
    let child;
    try {
      // Files can change after a download or an install, so a Mac app is checked every time.
      // A command can be a link into the same app.
      const app = platform === 'darwin' && (bundleOf(file) || bundleOf(fs.realpathSync.native(file)));
      if (app) await verify(app, { timeout: 60 * 1000 });
      child = spawn(file, ['webux', '--hosted', '--port', String(port)],
        { cwd: dataDir, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    } catch { return 'failed'; }
    const mine = hosted = { child, port };
    child.stdin.on('error', () => { /* It left before we closed its input. */ });
    const ended = new Promise(resolve => {
      const end = code => {
        mine.code = code;
        if (hosted === mine) {
          hosted = null;
          lost();
        }
        resolve({});
      };
      child.once('error', () => end(null));
      // Unlike exit, close waits for the last line of output.
      child.once('close', end);
    });
    // The reader stays attached, because a full pipe would stall the engine.
    const greeting = new Promise(resolve => {
      createInterface({ input: child.stdout }).once('line', line => {
        try { resolve(Object(JSON.parse(line))); }
        catch { /* Not a greeting. The exit code will say why. */ }
      });
    });
    const { jacked_hosted: hello, port: owner } = await Promise.race([greeting, ended, pause(startLimit, {}, { ref: false })]);
    if (hello === 'starting' && await answers(port, () => hosted === mine)) return port;
    // Read before stopping it, which brings an exit code of its own.
    const { code } = mine;
    const gone = hosted === mine && stop();
    if (hello === 'busy' && owner != null) {
      if (validPort(owner) && await healthy(owner, 5000)) return owner;
      // Every other engine would meet the same owner.
      throw new Notice(messages.elsewhere);
    }
    await gone;
    if (hello === 'busy') return 'closing';
    if (code === 1) return 'taken';
    return code === 2 && !hello ? 'old' : 'failed';
  }

  async function launch(engine) {
    const tried = new Set();
    let taken = 0, patience;
    for (;;) {
      let port;
      do port = await freePort(); while (tried.has(port));
      tried.add(port);
      const result = await start(engine, port);
      if (result === 'closing') {
        // Usually our own last engine. While it finishes, it holds the accounts without a port.
        patience ??= Date.now() + stopLimit;
        if (Date.now() >= patience) throw new Notice(messages.elsewhere);
        await pause(500);
      } else if (result !== 'taken' || ++taken === 3) return result;
    }
  }

  async function resolve() {
    if (state.state === 'ready') {
      // The same page still answers, so its window can stay as it is.
      if (await stillThere(state.port)) return state.port;
      lost();
    }
    report('starting');
    if (hosted) {
      if (await healthy(hosted.port)) return ready(hosted.port);
      await stop();
    }
    if (await serviceRunning()) return ready(servicePort);
    await swap();
    const results = [];
    for (const engine of [managed, ...installed]) {
      if (!usable(engine)) continue;
      const result = await launch(engine);
      if (engine === managed) broken = !validPort(result) && result !== 'old';
      if (validPort(result)) return ready(result);
      results.push(result);
    }
    const failed = results.some(result => result !== 'old');
    // A finished download that could not move into place needs another try, not another download.
    if (waiting() || (failed && !asset)) throw new Notice(messages.failed);
    if (!asset) report('unsupported');
    else report('missing', failed ? messages.broken : results.length ? messages.old : messages.missing);
  }

  function ready(port) {
    report('ready', messages.ready, port);
    void refresh();
    return port;
  }

  // The dashboard asks again after every change, so stay quiet when nothing is new.
  async function refresh() {
    if (asking || state.state !== 'ready') return;
    asking = true;
    const { port } = state;
    const alive = await stillThere(port);
    let next;
    // The list names programs that this app will start. Take it only from an engine we
    // started ourselves, never from whatever else answers on a port.
    try { if (alive && hosted?.port === port) next = (await get(port, '/api/providers')).providers; }
    catch { /* Older engines have no list. The built-in assistants still work. */ }
    asking = false;
    if (state.state !== 'ready' || state.port !== port) return;
    if (!alive) return lost();
    if (JSON.stringify(next) === JSON.stringify(providers)) return;
    providers = next;
    changed();
  }

  async function release() {
    const response = await fetch(latest, { headers: { ...agent, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(30 * 1000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const { tag_name: tag, assets } = await response.json();
    const version = tag.replace(/^v/, '');
    const [file, sums] = [asset, sumsName].map(name => assets.find(item => item.name === name)?.browser_download_url);
    if (!/^\d+(\.\d+)*$/.test(version) || !file || !sums) throw new Notice(messages.unsigned);
    return { version, file, sums };
  }

  // Starts at our own releases. Every hop is checked before it is requested.
  async function* download(url, limit) {
    const signal = AbortSignal.timeout(60 * 60 * 1000);
    let response;
    for (let hops = 0; ; hops++) {
      const { protocol, host, href } = new URL(url);
      if (hops > 5 || protocol !== 'https:' || !hosts.includes(host) || (!hops && !href.startsWith(releases))) {
        throw new Error('Refused a download address.');
      }
      response = await fetch(href, { headers: agent, redirect: 'manual', signal });
      const next = response.headers.get('location');
      if (!next || response.status < 300 || response.status > 399) break;
      await response.body?.cancel();
      url = new URL(next, url).href;
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    yield* read(response, limit);
  }

  async function unpack(file, work, version) {
    // Mounting hands the image to the system, so check who made it first.
    try { await codesign(['-R', imageRule, file]); }
    catch { throw new Notice(messages.unsigned); }
    const volume = path.join(work, 'volume');
    fs.mkdirSync(volume);
    try {
      await execute('/usr/bin/hdiutil', ['attach', '-nobrowse', '-readonly', '-mountpoint', volume, file]);
      await execute('/usr/bin/ditto', [path.join(volume, 'Jacked.app'), staging]);
    } finally {
      await execute('/usr/bin/hdiutil', ['detach', volume])
        .catch(() => execute('/usr/bin/hdiutil', ['detach', '-force', volume]))
        .catch(() => { /* It was never mounted. */ });
    }
    try {
      await verify(staging);
      // An old build is signed too. It must not pass as the new release.
      const { version: built } = readJson(path.join(staging, 'Contents/Resources/jacked-bundle.json'));
      if (built !== version) throw new Error('This is another version.');
    } catch { throw new Notice(messages.unsigned); }
  }

  // Leaves a verified copy in staging. Returns false when ours is already the latest.
  async function fetchEngine() {
    const { version, file, sums } = await release();
    const { version: current, staged } = saved();
    // A copy that does not start is worth replacing with the same version.
    if (usable(managed) && !broken && !newer(version, staged || current || '0')) return false;
    fs.mkdirSync(root, { recursive: true });
    saveJson(record, { version: current });
    await remove(staging);
    for (const name of fs.readdirSync(root).filter(item => item.startsWith('download-'))) {
      // Quitting in the middle of setup leaves the disk image open.
      await execute('/usr/bin/hdiutil', ['detach', '-force', path.join(root, name, 'volume')]).catch(() => { /* It was closed. */ });
      await remove(path.join(root, name)).catch(() => { /* Left by an interrupted download. */ });
    }
    const work = fs.mkdtempSync(path.join(root, 'download-'));
    try {
      const list = Buffer.concat(await Array.fromAsync(download(sums, 64 * 1024))).toString();
      const expected = list.split(/\r?\n/).find(line => line.slice(64) === '  ' + asset)?.slice(0, 64).toLowerCase();
      const archive = path.join(work, asset);
      const hash = createHash('sha256');
      await pipeline(download(file, downloadLimit), async function* (chunks) {
        for await (const chunk of chunks) {
          hash.update(chunk);
          yield chunk;
        }
      }, fs.createWriteStream(archive, { flags: 'wx', mode: 0o600 }));
      if (hash.digest('hex') !== expected) throw new Notice(messages.damaged);
      try { await unpack(archive, work, version); }
      catch (error) { throw error instanceof Notice ? error : new Notice(messages.unpack); }
    } catch (error) {
      await remove(staging).catch(() => { /* Never used without the record below. */ });
      throw error;
    } finally {
      await remove(work).catch(() => { /* The next download tries again. */ });
    }
    saveJson(record, { version: current, staged: version });
    broken = false;
    return true;
  }

  // Setup and the background check share one download.
  function install() {
    installing ??= fetchEngine().finally(() => { installing = null; });
    return installing;
  }

  // Runs only while our engine is stopped.
  async function swap() {
    const old = copy + '.old';
    const has = fs.existsSync;
    function note(version) {
      try { saveJson(record, { version }); }
      catch { /* The next start writes it. */ }
    }
    function restore() {
      try { if (!has(copy) && has(old)) fs.renameSync(old, copy); }
      catch { /* The next start tries again. */ }
    }
    // Another program can hold new files for a moment.
    for (let tries = 0; tries < 5; tries++) {
      // Without a copy in place, the old one may be all that is left.
      if (has(copy)) await remove(old).catch(() => { /* Then the move below fails and the copy stays. */ });
      const { version, staged } = saved();
      if (!staged || !has(staging)) {
        // An earlier move can finish without writing its record.
        const moved = has(copy);
        restore();
        if (staged) note(moved ? staged : version);
        return;
      }
      try {
        if (has(copy)) fs.renameSync(copy, old);
        fs.renameSync(staging, copy);
        note(staged);
        void remove(old).catch(() => { /* Removed at the next start. */ });
        return;
      } catch { restore(); }
      await pause(400);
    }
  }

  async function update() {
    if (!usable(managed)) return;
    try { await install(); }
    catch { /* The working copy stays. The next check tries again. */ }
  }

  // A second click joins the first. Resolves with a port when there is a page to open.
  function only(work) {
    task ??= work().catch(error => {
      const setup = state.state === 'downloading';
      const disk = ['ENOSPC', 'EACCES', 'EPERM'].includes(error.code);
      const reason = !setup ? messages.failed : disk ? messages.unpack : messages.offline;
      report('error', error instanceof Notice ? error.message : reason, null, setup);
    }).finally(() => { task = null; });
    return task;
  }
  const open = () => only(resolve);
  const setup = () => only(async () => {
    if (!asset) return report('unsupported');
    report('downloading');
    // Setup is only offered when no engine works, so an unchanged release cannot help.
    // A copy that the background check already downloaded can.
    if (!await install() && !waiting()) throw new Notice(messages.unsigned);
    return resolve();
  });

  return { state, open, setup, update, refresh, stop, get providers() { return providers; } };
}
module.exports = { createAccounts, newer };
