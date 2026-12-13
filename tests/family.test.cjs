const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createFamily } = require('../desktop/family.cjs');

function setup(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'family-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { dataDir: path.join(home, 'prefs'), defaultDir: path.join(home, 'First') };
  const open = () => createFamily(options);
  return { home, open, family: open() };
}

test('opening an existing project respects off, selection survives restart and siblings stay separate', t => {
  const { family, open, home } = setup(t);
  assert.equal(family.snapshot().current, null);
  const first = family.add().current;
  assert.equal(first.state, 'on');
  assert.equal(family.pathFor('hub'), path.join(first.folder, 'index.html'));
  family.setBuddy(false);
  const second = family.add(path.join(home, 'Second')).current;
  assert.equal(second.state, 'on');
  const existing = family.add(first.folder);
  assert.equal(existing.current.state, 'off');
  assert.equal(existing.projects.length, 2);
  const reopened = open();
  assert.deepEqual(reopened.snapshot(), existing);
  assert.equal(reopened.select(second.id).current.state, 'on');
  fs.unlinkSync(path.join(second.folder, 'CLAUDE.md'));
  const fresh = createFamily({ dataDir: path.join(home, 'new-prefs'), defaultDir: second.folder });
  assert.equal(fresh.add().current.state, 'error');
  assert.equal(fresh.setBuddy(false).current.state, 'off');
  assert.equal(fresh.setBuddy(true).current.state, 'on');
  assert.throws(() => reopened.select('unknown'));
  assert.equal(reopened.snapshot().current.id, second.id);
});

test('an app update can replace verified old instructions on reactivation', t => {
  const { family } = setup(t);
  const { folder } = family.add().current;
  const file = path.join(folder, 'AGENTS.md');
  const manifest = path.join(folder, '.jacked-kids-kit', 'install.json');
  const original = fs.readFileSync(file, 'utf8');
  const earlier = original + '\nPrior version';
  fs.writeFileSync(file, earlier);
  const receipt = JSON.parse(fs.readFileSync(manifest));
  receipt.hashes['AGENTS.md'] = createHash('sha256').update(earlier).digest('hex');
  fs.writeFileSync(manifest, JSON.stringify(receipt));
  assert.equal(family.setBuddy(false).current.state, 'off');
  assert.equal(family.setBuddy(true).current.state, 'on');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(family.setBuddy(false).current.state, 'off');
});

test('learning settings preserve stickers, expose only the summary and refuse malformed cards', t => {
  const { family } = setup(t);
  const { folder } = family.add().current;
  const file = path.join(folder, '.jacked-kids', 'player-card.json');
  family.setLearning('light');
  const card = JSON.parse(fs.readFileSync(file));
  card.kid.firstName = 'Private';
  card.learning.wall.push({ conceptId: 'loop', kidName: 'Repeat' });
  fs.writeFileSync(file, JSON.stringify(card));
  const state = family.setLearning('strict').current;
  assert.equal(state.points, 10);
  assert.deepEqual(state.concepts, ['Repeat']);
  assert.equal(state.learning, 'strict');
  assert.equal('kid' in state, false);
  const updated = JSON.parse(fs.readFileSync(file));
  assert.deepEqual(updated.learning, card.learning);
  assert.deepEqual(updated.kid, card.kid);
  fs.writeFileSync(file, '{"version":');
  assert.throws(() => family.setLearning('off'), /player-card/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"version":');
  assert.equal(family.setBuddy(false).current.state, 'off');
});

test('reject linked private folders and missing projects without touching their targets', t => {
  const { family, home } = setup(t);
  const { folder } = family.add().current;
  const target = path.join(home, 'Elsewhere');
  fs.mkdirSync(target);
  fs.symlinkSync(target, path.join(folder, '.jacked-kids'), 'junction');
  assert.throws(() => family.setLearning('off'), /linked/);
  assert.deepEqual(fs.readdirSync(target), []);
  fs.renameSync(folder, path.join(home, 'Moved'));
  assert.throws(() => family.setBuddy(true), /moved/);
  assert.equal(fs.existsSync(folder), false);
});

test('nested projects cannot inherit a parent buddy after switching off', t => {
  const { family } = setup(t);
  const first = family.add().current;
  const inside = path.join(first.folder, 'apps', 'Sibling');
  assert.throws(() => family.add(inside), /outside the existing/);
  assert.equal(family.snapshot().current.id, first.id);
  assert.equal(fs.existsSync(path.join(inside, 'AGENTS.md')), false);
});
