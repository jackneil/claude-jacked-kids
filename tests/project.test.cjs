const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync, spawn } = require('node:child_process');
const { once } = require('node:events');

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'buddy-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'My Creations');
  const file = name => path.join(root, name);
  const read = name => fs.readFileSync(file(name), 'utf8');
  function run(action, expected = 0) {
    const result = spawnSync(process.execPath, [path.resolve(__dirname, '../jacked-kids.cjs'), action, root],
      { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } });
    assert.equal(result.status, expected, result.stderr);
    return result.stdout + result.stderr;
  }
  return { home, root, file, read, run };
}

test('shared guide includes the full roster and teaching resources', t => {
  const { home, read, run } = fixture(t);
  run('on');
  assert.deepEqual(fs.readdirSync(home), ['My Creations']);
  assert.match(read('CLAUDE.md'), /^@AGENTS\.md$/m);
  const rules = read('AGENTS.md');
  assert.match(rules, /Brain Boost/);
  assert.match(rules, /Never upload/);
  const guide = '.jacked-kids-kit/guide/';
  for (const name of ['make-a-game', 'make-an-app', 'change-it', 'oops-go-back', 'play-it',
    'my-creations', 'about-me', 'teach-and-check', 'build-my-arcade', 'put-it-online']) {
    assert.ok(rules.includes(name), name);
    assert.ok(read(guide + name + '/SKILL.md').includes('name: ' + name));
  }
  assert.ok(JSON.parse(read(guide + 'teach-and-check/concept-cards.json')).cards.length);
  assert.ok(read(guide + 'teach-and-check/reference/judging-and-safety.md'));
  assert.match(read('.gitignore'), /^\.jacked-kids\/$/m);
});

test('switching repeatedly preserves creations and learning', t => {
  const { file, read, run } = fixture(t);
  run('on');
  const items = ['games/sample-catcher/game.js', 'apps/sample-list/app.js', 'assets/brain-wall.js',
    '.jacked-kids/player-card.json', 'app-data/list.json'];
  fs.mkdirSync(file('.jacked-kids'));
  fs.mkdirSync(file('app-data'));
  for (const name of items) fs.writeFileSync(file(name), 'mine');
  const config = read('arcade.config.js');
  run('on');
  run('off');
  run('off');
  assert.match(run('status'), /project OFF/);
  for (const name of ['AGENTS.md', 'CLAUDE.md']) assert.equal(fs.existsSync(file(name)), false);
  run('on');
  assert.match(run('status'), /project ON/);
  assert.equal(read('arcade.config.js'), config);
  for (const name of items) assert.equal(read(name), 'mine');
});

test('refuse unrelated folders and edited instructions before changing either file', t => {
  const { file, read, root, run } = fixture(t);
  fs.mkdirSync(root);
  fs.writeFileSync(file('AGENTS.md'), 'existing');
  run('on', 1);
  assert.equal(read('AGENTS.md'), 'existing');
  assert.deepEqual(fs.readdirSync(root), ['AGENTS.md']);
  fs.unlinkSync(file('AGENTS.md'));
  run('on');
  const original = read('AGENTS.md');
  fs.appendFileSync(file('CLAUDE.md'), 'family note');
  for (const action of ['on', 'off', 'status']) assert.match(run(action, 1), /CLAUDE.md/);
  assert.equal(read('AGENTS.md'), original);
  assert.match(read('CLAUDE.md'), /family note$/);
});

test('two arcades on one browser origin have independent lists and scores', t => {
  const keys = [];
  for (let i = 0; i < 2; i++) {
    const { run, read } = fixture(t);
    run('on');
    const window = {};
    for (const file of ['arcade.config.js', 'assets/store.js', 'assets/scores.js']) {
      vm.runInNewContext(read(file), { window });
    }
    keys.push(window.AppStore._key('list'), window.ArcadeScores._key('game'));
  }
  assert.equal(new Set(keys).size, keys.length);
});

test('local preview serves playable pages and protects private files', { timeout: 15000 }, async t => {
  const { file, run } = fixture(t);
  run('on');
  fs.mkdirSync(file('.jacked-kids'));
  fs.writeFileSync(file('.jacked-kids/player-card.json'), '{}');
  fs.mkdirSync(file('app-data'));
  fs.writeFileSync(file('app-data/list.json'), '{}');
  fs.symlinkSync(file('.jacked-kids'), file('assets/link'), 'junction');
  const server = spawn(process.execPath, [file('dev-server.js'), '0']);
  t.after(async () => {
    if (server.exitCode === null) {
      const closed = once(server, 'close');
      server.kill();
      await closed;
    }
  });
  let output = '';
  for await (const chunk of server.stdout.iterator({ destroyOnReturn: false })) {
    output += chunk;
    if (/127\.0\.0\.1:\d+\s/.test(output)) break;
  }
  const base = output.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  for (const route of ['/', '/games/sample-catcher/', '/apps/sample-list/index.html', '/assets/store.js']) {
    assert.equal((await fetch(base + route)).status, 200, route);
  }
  for (const route of ['/AGENTS.md', '/.jacked-kids/player-card.json', '/app-data/list.json',
    '/assets/link/player-card.json', '/%zz', '/assets/..%2f.jacked-kids/player-card.json']) {
    assert.equal((await fetch(base + route)).status, 404, route);
  }
});

test('resume interrupted setup, allow a Card reset and check the kit before reactivation', t => {
  const { file, root, run } = fixture(t);
  fs.mkdirSync(root);
  fs.writeFileSync(file('.jacked-kids-setup'), 'x'.repeat(100));
  assert.match(run('on', 1), /Invalid setup ID/);
  fs.writeFileSync(file('.jacked-kids-setup'), require('node:crypto').randomUUID());
  run('on');
  fs.mkdirSync(file('.jacked-kids'));
  fs.writeFileSync(file('.jacked-kids/player-card.json'), '{}');
  fs.rmSync(file('.jacked-kids'), { recursive: true });
  run('off');
  fs.unlinkSync(file('.jacked-kids-kit/guide/teach-and-check/SKILL.md'));
  assert.match(run('on', 1), /Missing recipe/);
  for (const name of ['AGENTS.md', 'CLAUDE.md']) assert.equal(fs.existsSync(file(name)), false);
});
