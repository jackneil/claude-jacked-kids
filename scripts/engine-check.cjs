// The one check the pretend engine of the smoke test cannot make: download the real,
// published Jacked, let codesign judge it, start it and ask it who it is.
// Mac with Apple silicon only. Run it by hand: it needs the network and about 130 MB,
// and it fails while the latest Jacked release has no signed Mac build.
//
//   node scripts/engine-check.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  console.log('SKIP: the engine is downloaded on a Mac with Apple silicon only.');
  process.exit(0);
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kids-engine-'));
// The engine keeps its accounts under the home folder. A throwaway one leaves this
// machine's own Jacked, if it has one, alone. The engine inherits it from this process.
process.env.HOME = path.join(work, 'home');
fs.mkdirSync(process.env.HOME);
fs.mkdirSync(path.join(work, 'data'));

// The engine must not inherit a token, so it leaves the environment here.
const token = process.env.GITHUB_TOKEN;
delete process.env.GITHUB_TOKEN;

const { createAccounts } = require('../desktop/accounts.cjs');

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

const read = async (port, route) => {
  const response = await fetch('http://127.0.0.1:' + port + route, { signal: AbortSignal.timeout(15 * 1000) });
  assert.equal(response.status, 200, route);
  return response;
};

(async () => {
  let seen = '';
  const accounts = createAccounts({
    dataDir: path.join(work, 'data'),
    // No engine of this machine: the downloaded copy is the one under test.
    installed: [],
    fetch: traced,
    changed() {
      const line = accounts.state.state + ': ' + accounts.state.message;
      if (line !== seen) console.log(seen = line);
    }
  });
  try {
    assert.equal(await accounts.open(), undefined);
    assert.equal(accounts.state.state, 'missing');
    const port = await accounts.setup();
    assert.equal(accounts.state.state, 'ready', accounts.state.message);
    assert.equal(accounts.state.managed, true);

    const version = await (await read(port, '/api/version')).json();
    assert.equal(version.hosted, true);
    const { providers } = await (await read(port, '/api/providers')).json();
    assert.deepEqual(providers.map(item => item.id).sort(), ['antigravity', 'claude', 'codex', 'grok']);
    assert.match(await (await read(port, '/')).text(), /data-hosted="1"/);
    const { version: recorded } = JSON.parse(fs.readFileSync(path.join(work, 'data/engine/engine.json'), 'utf8'));
    assert.equal(recorded, version.current);

    await accounts.stop();
    await assert.rejects(fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(3000) }));
    console.log('ENGINE_OK: Jacked ' + version.current + ' downloaded, passed codesign, served the hosted dashboard on port '
      + port + ' and stopped.');
  } catch (error) {
    await accounts.stop();
    console.error('ENGINE_FAIL: ' + accounts.state.state + ': ' + accounts.state.message);
    console.error(error);
    process.exitCode = 1;
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
})();
