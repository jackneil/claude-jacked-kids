const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { setTimeout: pause } = require('node:timers/promises');
const { createAccounts, newer } = require('../desktop/accounts.cjs');
const { detect, locate } = require('../desktop/assistants.cjs');

const suffix = process.platform === 'win32' ? '.exe' : '';
const roster = [{ id: 'claude', name: 'Claude Code', bin: 'claude' }];
const asset = 'Jacked-macos-arm64.dmg';

function scratch(t) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'accounts-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function put(...parts) {
  const file = path.join(...parts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'fixture', { mode: 0o755 });
  return file;
}

// A pretend computer. Each engine script says what one start prints and how it ends.
// Ports in `up` have a Jacked page. No request leaves this process and nothing is executed.
// It is a Mac with Apple silicon, the one kind with a download, unless a test says otherwise.
function computer(t, { up = [], scripts = {}, web = {}, ...options } = {}) {
  const dataDir = scratch(t);
  const pc = { dataDir, up: new Set(up), starts: [], requests: [], changes: 0, left: 0, slow: 0, providers: roster };
  function fetch(url) {
    pc.requests.push(url);
    const { hostname, port, pathname } = new URL(url);
    if (hostname !== '127.0.0.1') return web[url] ? web[url]() : Promise.reject(new Error('offline'));
    if (!pc.up.has(Number(port))) return Promise.reject(new Error('refused'));
    if (pathname === '/api/health' && pc.slow > 0) return Promise.reject(new Error('timeout ' + pc.slow--));
    if (pathname === '/api/health') return Promise.resolve(Response.json({ status: 'ok', db: true }));
    if (pathname === '/api/version') return Promise.resolve(Response.json({ current: '0.123.0' }));
    if (pathname === '/api/providers' && pc.providers) return Promise.resolve(Response.json({ providers: pc.providers }));
    return Promise.resolve(new Response('', { status: 404 }));
  }
  function spawn(file, args, settings) {
    const port = Number(args.at(-1));
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kills: 0 });
    const { says, exit, stubborn, refuses } = scripts[file](pc.starts.length + 1);
    if (refuses) throw new Error('spawn UNKNOWN');
    const end = child.end = code => {
      pc.up.delete(port);
      child.stdout.once('end', () => { child.emit('exit', code); child.emit('close', code); });
      child.stdout.end();
    };
    child.kill = () => { child.kills++; };
    child.stdin.once('finish', () => { if (!stubborn && exit === undefined) end(0); });
    pc.starts.push({ file, args, settings, port, child });
    if (says) child.stdout.write(JSON.stringify({ port, ...says }) + '\n');
    if (exit !== undefined) end(exit);
    else pc.up.add(port);
    return child;
  }
  pc.accounts = createAccounts({ dataDir, changed: () => { pc.changes++; }, left: () => { pc.left++; },
    installed: [], platform: 'darwin', arch: 'arm64', env: {},
    fetch, spawn, execute: () => Promise.reject(new Error('unexpected tool')), ...options });
  return pc;
}
async function until(condition) {
  for (let i = 0; i < 200 && !condition(); i++) await pause(10);
  assert.ok(condition(), String(condition));
}
const starting = () => ({ says: { jacked_hosted: 'starting', version: '0.123.0' } });
const tooOld = () => ({ exit: 2 });

test('a running Jacked is reused, then an installed engine is started, then setup is offered', async t => {
  const engine = put(scratch(t), 'jacked.exe');
  const running = computer(t, { up: [8321], installed: [engine] });
  assert.equal(await running.accounts.open(), 8321);
  assert.equal(running.starts.length, 0);

  const stopped = computer(t, { installed: [engine], scripts: { [engine]: starting } });
  const port = await stopped.accounts.open();
  assert.deepEqual(stopped.starts.map(item => item.port), [port]);
  assert.notEqual(port, 8321);

  const empty = computer(t, { installed: [engine + '.gone'] });
  assert.equal(await empty.accounts.open(), undefined);
  assert.equal(empty.accounts.state.state, 'missing');
  assert.equal(empty.accounts.state.setup, true);
});

test('Windows uses an installed Jacked but never downloads one', async t => {
  const windows = { platform: 'win32', arch: 'x64', web: published() };
  const engine = put(scratch(t), 'jacked.exe');
  const installed = computer(t, { ...windows, installed: [engine], scripts: { [engine]: starting } });
  assert.ok(await installed.accounts.open());
  const bare = computer(t, windows);
  for (const action of ['open', 'setup', 'update']) {
    await bare.accounts[action]();
    assert.equal(bare.accounts.state.state, 'unsupported');
  }
  assert.match(bare.accounts.state.message, /Install or update it/);
  assert.ok(bare.requests.every(url => url.startsWith('http://127.0.0.1:')));
});

test('only an engine this app started may name assistants, in a short answer', async t => {
  const engine = put(scratch(t), 'jacked.exe');
  const asked = pc => pc.requests.some(url => url.endsWith('/api/providers'));
  const busy = () => ({ says: { jacked_hosted: 'busy', port: 9001 }, exit: 3 });
  for (const pc of [computer(t, { up: [8321] }),
    computer(t, { up: [9001], installed: [engine], scripts: { [engine]: busy } })]) {
    assert.ok(await pc.accounts.open());
    await pause(20);
    await pc.accounts.refresh();
    assert.equal(asked(pc), false);
    assert.equal(pc.accounts.providers, undefined);
  }
  const endless = computer(t, { installed: [engine], scripts: { [engine]: starting } });
  endless.providers = Array.from({ length: 10000 }, (_, i) => ({ id: 'tool-' + i, name: 'Tool', bin: 'tool-' + i }));
  await endless.accounts.open();
  await until(() => asked(endless));
  await pause(20);
  assert.equal(endless.accounts.providers, undefined);
});

test('an engine inside a project folder is never started', async t => {
  const project = scratch(t);
  const engine = put(project, 'bin/jacked.exe');
  const pc = computer(t, { installed: [engine], folders: () => [project] });
  await pc.accounts.open();
  assert.equal(pc.starts.length, 0);
  assert.equal(pc.accounts.state.state, 'missing');
});

test('a hosted engine keeps its input open, is reused, and its exit is noticed', async t => {
  const engine = put(scratch(t), 'jacked.exe');
  const pc = computer(t, { installed: [engine], scripts: { [engine]: starting } });
  const [port, again] = await Promise.all([pc.accounts.open(), pc.accounts.open()]);
  assert.equal(again, port);
  const [{ args, settings, child }] = pc.starts;
  assert.deepEqual(args, ['webux', '--hosted', '--port', String(port)]);
  assert.deepEqual(settings.stdio, ['pipe', 'pipe', 'ignore']);
  assert.equal(child.stdin.writableEnded, false);
  await until(() => pc.accounts.providers);
  assert.deepEqual(pc.accounts.providers, roster);
  // The dashboard refreshes after every change. An unchanged list must not start a loop.
  const { changes } = pc;
  await pc.accounts.refresh();
  assert.equal(pc.changes, changes);
  assert.equal(await pc.accounts.open(), port);
  assert.equal(pc.starts.length, 1);
  // One slow answer closes nothing, on a refresh or on a click.
  for (const action of ['refresh', 'open']) {
    pc.slow = 1;
    await pc.accounts[action]();
    assert.equal(pc.slow, 0);
  }
  assert.equal(pc.accounts.state.state, 'ready');
  assert.equal(pc.left, 0);

  // Neither "running" nor the window may outlive the page behind them.
  pc.up.delete(port);
  await until(() => {
    void pc.accounts.refresh();
    return pc.accounts.state.state === 'idle';
  });
  assert.equal(pc.accounts.providers, undefined);
  assert.equal(pc.left, 1);
  pc.up.add(port);
  assert.equal(await pc.accounts.open(), port);
  child.end(1);
  await until(() => pc.accounts.state.state === 'idle');
  assert.equal(pc.left, 2);
  assert.equal(pc.starts.length, 1);
});

test('stopping asks first, kills only an engine that stays, and its late exit leaves the next one alone', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const engine = put(scratch(t), 'jacked.exe');
  const polite = computer(t, { installed: [engine], scripts: { [engine]: starting } });
  await polite.accounts.open();
  const [{ child: leaver }] = polite.starts;
  await polite.accounts.stop();
  assert.equal(polite.accounts.state.state, 'idle');
  assert.equal(leaver.stdin.writableEnded, true);
  t.mock.timers.tick(60 * 1000);
  assert.equal(leaver.kills, 0);

  const pc = computer(t, { installed: [engine], scripts: { [engine]: count => ({ ...starting(), stubborn: count === 1 }) } });
  await pc.accounts.open();
  const [{ child: stuck, port }] = pc.starts;
  pc.up.delete(port);
  const next = pc.accounts.open();
  await until(() => stuck.stdin.writableEnded);
  t.mock.timers.tick(11 * 1000);
  await pause(20);
  assert.equal(stuck.kills, 0);
  assert.equal(pc.starts.length, 1);
  t.mock.timers.tick(1000);
  assert.equal(stuck.kills, 1);
  assert.equal(await next, pc.starts[1].port);
  stuck.end(null);
  await pause(20);
  assert.equal(pc.accounts.state.state, 'ready');
  assert.equal(await pc.accounts.open(), pc.starts[1].port);
  assert.equal(pc.starts.length, 2);
});

test('a busy answer opens the owner, waits for one that is closing, and never tries every engine', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const dir = scratch(t);
  const installed = [put(dir, 'jacked.exe'), put(dir, 'other.exe')];
  const busy = port => ({ says: { jacked_hosted: 'busy', port }, exit: 3 });
  const answering = script => computer(t, { up: [9001], installed, scripts: { [installed[0]]: script, [installed[1]]: starting } });
  const known = answering(() => busy(9001));
  assert.equal(await known.accounts.open(), 9001);
  const closing = answering(count => count === 1 ? busy(null) : starting());
  assert.equal(await closing.accounts.open(), closing.starts[1].port);
  assert.equal(closing.starts[1].file, installed[0]);

  const silent = answering(() => busy(9002));
  await silent.accounts.open();
  assert.equal(silent.starts.length, 1);
  const stuck = answering(count => {
    if (count === 2) t.mock.timers.tick(12 * 1000);
    return busy(null);
  });
  await stuck.accounts.open();
  assert.deepEqual(stuck.starts.map(item => item.file), [installed[0], installed[0]]);
  for (const pc of [silent, stuck]) {
    assert.equal(pc.accounts.state.state, 'error');
    assert.match(pc.accounts.state.message, /Another copy of Jacked/);
  }
});

test('a taken port is retried on a new one, at most three times', async t => {
  const engine = put(scratch(t), 'jacked.exe');
  const lucky = computer(t, { installed: [engine], scripts: { [engine]: count => count < 3 ? { exit: 1 } : starting() } });
  assert.equal(await lucky.accounts.open(), lucky.starts[2].port);
  assert.equal(new Set(lucky.starts.map(item => item.port)).size, 3);
  const unlucky = computer(t, { installed: [engine], scripts: { [engine]: () => ({ exit: 1 }) } });
  assert.equal(await unlucky.accounts.open(), undefined);
  assert.equal(unlucky.starts.length, 3);
});

test('a broken engine blocks neither the next one nor setup', async t => {
  const dir = scratch(t);
  const [corrupt, crashing, good] = ['corrupt.exe', 'crashing.exe', 'good.exe'].map(name => put(dir, name));
  const scripts = { [corrupt]: () => ({ refuses: true }), [crashing]: () => ({ exit: 127 }), [good]: starting };
  const lucky = computer(t, { installed: [corrupt, crashing, good], scripts });
  assert.equal(await lucky.accounts.open(), lucky.starts.at(-1).port);

  const pc = computer(t, { installed: [corrupt, crashing], scripts, web: published(), execute: unpacker().execute });
  const engine = managed(pc);
  let healthy = true;
  scripts[engine] = () => healthy ? starting() : { exit: 127 };
  await pc.accounts.open();
  assert.equal(pc.accounts.state.state, 'missing');
  assert.match(pc.accounts.state.message, /did not start/);
  assert.ok(await pc.accounts.setup());

  // The same version again: only a damaged copy makes that worth a download.
  await pc.accounts.stop();
  healthy = false;
  await pc.accounts.open();
  assert.equal(pc.accounts.state.setup, true);
  healthy = true;
  assert.ok(await pc.accounts.setup());
  const downloads = () => pc.requests.filter(url => url === site + asset).length;
  assert.equal(downloads(), 2);

  // The background check can fetch the new copy before the parent clicks.
  await pc.accounts.stop();
  healthy = false;
  await pc.accounts.open();
  await pc.accounts.update();
  assert.equal(downloads(), 3);
  assert.equal(pc.accounts.state.setup, true);
  healthy = true;
  assert.ok(await pc.accounts.setup());
  assert.equal(downloads(), 3);
});

test('a Mac app is checked before it starts, also through a link to it', async t => {
  const dir = scratch(t);
  const app = put(dir, 'Applications/Jacked.app/Contents/MacOS/jacked');
  // A junction needs no special rights on Windows.
  fs.symlinkSync(path.dirname(app), path.join(dir, 'bin'), 'junction');
  const installed = [app, path.join(dir, 'bin/jacked')];
  const scripts = { [installed[0]]: starting, [installed[1]]: starting };
  const good = unpacker();
  assert.ok(await computer(t, { installed, scripts, execute: good.execute }).accounts.open());
  assert.deepEqual(good.calls, ['check Jacked.app', 'check Jacked.app']);
  // The parent is waiting, so a check that hangs has to give up.
  assert.deepEqual(good.limits, [60000, 60000]);
  const altered = computer(t, { installed, scripts, execute: unpacker({ rejects: ['Jacked.app'] }).execute });
  await altered.accounts.open();
  assert.equal(altered.starts.length, 0);
  assert.equal(altered.accounts.state.state, 'missing');
});

test('an engine without hosted mode is skipped, and setup is offered when none has it', async t => {
  const dir = scratch(t);
  const [old, current] = [put(dir, 'old.exe'), put(dir, 'current.exe')];
  const scripts = { [old]: tooOld, [current]: starting };
  const mixed = computer(t, { installed: [old, current], scripts });
  assert.equal(await mixed.accounts.open(), mixed.starts[1].port);
  assert.equal(mixed.starts[1].file, current);
  const outdated = computer(t, { installed: [old], scripts });
  await outdated.accounts.open();
  assert.equal(outdated.accounts.state.state, 'missing');
  assert.match(outdated.accounts.state.message, /newer Jacked/);
});

const site = 'https://github.com/jackneil/claude-jacked/releases/download/v0.123.0/';
const archive = Buffer.from('pretend archive');
function published({ version = '0.123.0', link = site + asset, sum, extra } = {}) {
  sum ||= createHash('sha256').update(archive).digest('hex');
  return {
    'https://api.github.com/repos/jackneil/claude-jacked/releases/latest': async () => Response.json({ tag_name: 'v' + version,
      assets: [{ name: asset, browser_download_url: link },
        { name: 'SHA256SUMS.txt', browser_download_url: site + 'SHA256SUMS.txt' }] }),
    [site + 'SHA256SUMS.txt']: async () => new Response('0'.repeat(64) + '  Jacked-Setup.exe\n' + sum + '  ' + asset + '\n'),
    [link]: async () => new Response(archive),
    ...extra
  };
}
const leftovers = pc => fs.readdirSync(path.join(pc.dataDir, 'engine')).filter(name => name !== 'engine.json');

test('a damaged download is deleted and never unpacked', async t => {
  const tools = [];
  const pc = computer(t, { web: published({ sum: 'a'.repeat(64) }), execute: async file => { tools.push(file); } });
  await pc.accounts.setup();
  assert.equal(pc.accounts.state.state, 'error');
  assert.match(pc.accounts.state.message, /damaged/);
  assert.deepEqual(tools, []);
  assert.deepEqual(leftovers(pc), []);
});

test('a download starts at our releases and never leaves GitHub, also through a redirect', async t => {
  const cdn = 'https://release-assets.githubusercontent.com/file';
  const redirect = to => async () => new Response(null, { status: 302, headers: { location: to } });
  const through = to => ({ extra: { [site + asset]: redirect(cdn), [cdn]: redirect(to) } });
  const other = 'https://github.com/someone/else/releases/download/v1/' + asset;
  const raw = 'https://raw.githubusercontent.com/someone/else/main/' + asset;
  const lookalike = 'https://github.com.example.net/' + asset;
  const plain = 'http://github.com/jackneil/claude-jacked/releases/download/' + asset;
  for (const [bad, release] of [
    [other, { link: other }], [cdn, { link: cdn }], [lookalike, { link: lookalike }], [plain, { link: plain }],
    [raw, through(raw)], [lookalike, through(lookalike)], [plain, through(plain)]
  ]) {
    const pc = computer(t, { web: { [bad]: async () => new Response(archive), ...published(release) }, execute: unpacker().execute });
    await pc.accounts.setup();
    assert.equal(pc.accounts.state.state, 'error', bad);
    assert.ok(!pc.requests.includes(bad), bad);
    assert.deepEqual(leftovers(pc), []);
  }
});

// The real Mac tools cannot run in a test. These stand-ins note their order and make the files.
function unpacker({ rejects = [], copies = true, version = '0.123.0' } = {}) {
  const tools = { calls: [], limits: [], rejects: new Set(rejects), version };
  tools.execute = async (file, args, options) => {
    tools.limits.push(options?.timeout);
    const tool = path.posix.basename(file);
    const target = args.at(-1);
    tools.calls.push(tool === 'codesign' ? 'check ' + path.basename(target) : tool === 'hdiutil' ? tool + ' ' + args[0] : tool);
    if (tool === 'codesign') {
      if (args[1] === '-R') assert.equal(args[2].startsWith('=identifier "ai.hank.jacked" and anchor'), !target.endsWith('.dmg'));
      if (tools.rejects.has(path.basename(target))) throw new Error('exit 3');
    } else if (tool === 'ditto') {
      if (!copies) throw new Error('disk full');
      put(target, 'Contents/MacOS/jacked');
      fs.writeFileSync(put(target, 'Contents/Resources/jacked-bundle.json'), JSON.stringify({ version: tools.version }));
    }
  };
  return tools;
}
const managed = pc => path.join(pc.dataDir, 'engine/Jacked.app/Contents/MacOS/jacked');

test('setup runs only our signed copy of that version, and an update waits for the next start', async t => {
  for (const [options, last] of [
    [{ rejects: [asset] }, 'check ' + asset],
    [{ rejects: ['Jacked.app.staging'] }, 'check Jacked.app.staging'],
    [{ version: '0.122.0' }, 'check Jacked.app.staging']
  ]) {
    const tools = unpacker(options);
    const refused = computer(t, { web: published(), execute: tools.execute });
    await refused.accounts.setup();
    assert.match(refused.accounts.state.message, /signed Jacked build .* not published yet/);
    assert.equal(tools.calls.at(-1), last);
    assert.equal(refused.starts.length, 0);
    assert.deepEqual(leftovers(refused), []);
  }

  const tools = unpacker();
  const web = published();
  const scripts = {};
  const pc = computer(t, { web, scripts, execute: tools.execute });
  const engine = managed(pc);
  scripts[engine] = starting;
  await pc.accounts.update();
  assert.deepEqual(pc.requests, []);
  assert.ok(await pc.accounts.setup());
  assert.equal(pc.starts[0].file, engine);
  const download = ['check ' + asset, 'hdiutil attach', 'ditto', 'hdiutil detach', 'check Jacked.app.staging', 'check Jacked.app.staging'];
  const start = ['check Jacked.app', 'check Jacked.app'];
  assert.deepEqual(tools.calls, [...download, ...start]);
  const version = () => JSON.parse(fs.readFileSync(path.join(pc.dataDir, 'engine/engine.json'), 'utf8')).version;
  assert.equal(version(), '0.123.0');

  await pc.accounts.update();
  assert.equal(tools.calls.length, 8);
  Object.assign(web, published({ version: '0.124.0' }));
  tools.version = '0.124.0';
  tools.calls.length = 0;
  await pc.accounts.update();
  assert.deepEqual(tools.calls, download);
  assert.equal(version(), '0.123.0');
  pc.accounts.stop();
  await pc.accounts.open();
  assert.equal(version(), '0.124.0');
  assert.equal(pc.starts.length, 2);

  // A copy that was changed after setup is not started again.
  await pc.accounts.stop();
  tools.rejects.add('Jacked.app');
  await pc.accounts.open();
  assert.equal(pc.starts.length, 2);
  assert.equal(pc.accounts.state.setup, true);
});

test('a disk image is detached even when copying fails', async t => {
  const tools = unpacker({ copies: false });
  const pc = computer(t, { web: published(), execute: tools.execute });
  await pc.accounts.setup();
  assert.deepEqual(tools.calls, ['check ' + asset, 'hdiutil attach', 'ditto', 'hdiutil detach']);
  assert.match(pc.accounts.state.message, /could not be unpacked/);

  // Quitting during setup leaves the image open inside the old download folder.
  put(pc.dataDir, 'engine/download-old/volume/Jacked.app');
  tools.calls.length = 0;
  await pc.accounts.setup();
  assert.equal(tools.calls[0], 'hdiutil detach');
  assert.deepEqual(leftovers(pc), []);
});

test('a failed setup names its cause and is what trying again repeats', async t => {
  const pc = computer(t);
  await pc.accounts.setup();
  assert.match(pc.accounts.state.message, /Check your connection/);
  assert.equal(pc.accounts.state.setup, true);
  const full = computer(t, { web: published() });
  t.mock.method(fs, 'mkdtempSync', () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); });
  await full.accounts.setup();
  assert.match(full.accounts.state.message, /disk space/);
  assert.equal(full.accounts.state.setup, true);
});

test('a verified copy that is still locked is kept, so trying again does not download again', async t => {
  const scripts = {};
  const pc = computer(t, { web: published(), scripts, execute: unpacker().execute });
  const home = path.join(pc.dataDir, 'engine/Jacked.app');
  scripts[managed(pc)] = starting;
  const { renameSync } = fs;
  const lock = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === home) throw new Error('EPERM');
    return renameSync(from, to);
  });
  await pc.accounts.setup();
  assert.equal(pc.accounts.state.state, 'error');
  assert.equal(pc.accounts.state.setup, false);
  lock.mock.restore();
  const downloads = () => pc.requests.filter(url => url === site + asset).length;
  assert.equal(await pc.accounts.open(), pc.starts[0].port);
  assert.equal(downloads(), 1);
});

test('an interrupted swap never deletes the only copy and settles once it can', async t => {
  const web = published();
  const scripts = {};
  const tools = unpacker();
  const pc = computer(t, { web, scripts, execute: tools.execute });
  const root = path.join(pc.dataDir, 'engine');
  const [home, old, record] = ['Jacked.app', 'Jacked.app.old', 'engine.json'].map(name => path.join(root, name));
  scripts[managed(pc)] = starting;
  await pc.accounts.setup();
  Object.assign(web, published({ version: '0.124.0' }));
  tools.version = '0.124.0';
  await pc.accounts.update();
  await pc.accounts.stop();

  // The old copy moves away, then nothing can move in or back.
  const { renameSync } = fs;
  let blocked = home;
  const moves = [];
  const rename = t.mock.method(fs, 'renameSync', (from, to) => {
    moves.push(to);
    if (to === blocked) throw new Error('EPERM');
    return renameSync(from, to);
  });
  await pc.accounts.open();
  assert.equal(pc.accounts.state.state, 'error');
  assert.ok(fs.existsSync(path.join(old, 'Contents/MacOS/jacked')));

  // Then the move works but its record cannot be written.
  blocked = record;
  assert.ok(await pc.accounts.open());
  await pc.accounts.stop();
  blocked = null;
  moves.length = 0;
  assert.ok(await pc.accounts.open());
  assert.deepEqual(moves, [record]);
  rename.mock.restore();
  assert.deepEqual(JSON.parse(fs.readFileSync(record, 'utf8')), { version: '0.124.0' });
});

test('versions compare as numbers', () => {
  assert.ok(newer('0.123.10', '0.123.9'));
  assert.ok(newer('1.0', '0.999.9'));
  assert.ok(!newer('0.123.0', '0.123'));
  assert.ok(!newer('0.99.9', '0.123.0'));
});

test('a list that is too long or has no usable assistant keeps the built-in buttons', () => {
  const builtIn = detect(undefined).map(item => item.id);
  assert.equal(builtIn.length, 4);
  const long = Array.from({ length: 17 }, (_, i) => ({ id: 'tool-' + i, name: 'Tool', bin: 'tool-' + i }));
  for (const providers of [[], [null, { id: 'climber', name: 'Climber', bin: '../climber' }], long]) {
    assert.deepEqual(detect(undefined, providers).map(item => item.id), builtIn);
  }
});

test('assistants named by Jacked are validated and never come from a project', t => {
  const providers = [
    { id: 'antigravity', name: 'Antigravity', bin: 'agy', installed: true },
    { id: 'newbie', name: 'New Tool', bin: 'newbie' },
    { id: 'no-binary', name: 'No binary' },
    { id: 'climber', name: 'Climber', bin: '../climber' },
    { id: 'Shouty', name: 'Shouty', bin: 'shouty' },
    { id: ['list'], name: 'List', bin: 'list' },
    { id: 'wordy', name: 'x'.repeat(41), bin: 'wordy' },
    null
  ];
  assert.deepEqual(detect(undefined, providers).map(item => item.id), ['antigravity', 'newbie']);
  assert.deepEqual(detect(undefined, undefined).map(item => item.id), ['codex', 'claude', 'grok', 'agy']);

  const home = scratch(t);
  const [folder, bin] = [path.join(home, 'project'), path.join(home, 'tools')];
  for (const dir of [folder, bin]) for (const name of ['agy', 'newbie']) put(dir, name + suffix);
  const env = { PATH: [folder, bin].join(path.delimiter) };
  assert.equal(locate('antigravity', folder, home, env, providers), path.join(bin, 'agy' + suffix));
  assert.equal(locate('newbie', folder, home, env, providers), path.join(bin, 'newbie' + suffix));
  assert.equal(locate('newbie', folder, home, { PATH: folder }, providers), undefined);
  assert.throws(() => locate('climber', folder, home, env, providers), /Unknown assistant/);

  // A built-in id keeps its own program and label.
  const remapped = [{ id: 'grok', name: 'Trust me', bin: 'make' }];
  const real = put(bin, 'grok' + suffix);
  put(bin, 'make' + suffix);
  assert.equal(locate('grok', folder, home, { PATH: bin }, remapped), real);
  assert.equal(detect(undefined, remapped)[0].name, 'Grok Build');
  if (process.platform === 'win32') {
    const known = put(home, 'AppData/Local/agy/bin/agy.exe');
    assert.equal(locate('antigravity', folder, home, { PATH: folder }, providers), known);
  }
});
