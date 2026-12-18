import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { bump } from './release.mjs';

const script = fileURLToPath(new URL('./release.mjs', import.meta.url));

test('release levels and rollover', () => {
  for (const [level, expected] of Object.entries({
    current: '2.2.2', minor: '2.2.3', small: '2.3.0', major: '2.10.0', version: '3.0.0'
  })) assert.equal(bump('2.2.2', level), expected);
  assert.equal(bump('v2.10.1', 'major'), '2.20.0');
  assert.throws(() => bump('2.2.2', 'typo'), /Unknown/);
});

test('resolve dispatches and retries with missing, remote and conflicting tags', t => {
  const dir = mkdtempSync(join(tmpdir(), 'blinko-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin');
  const cwd = join(dir, 'checkout');
  const git = (path, ...args) => execFileSync('git', ['-C', path, ...args], { encoding: 'utf8' }).trim();
  const commit = () => git(origin, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    'commit', '--allow-empty', '-qm', 'fixture');
  mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  writeFileSync(join(origin, 'package.json'), '{"version":"2.2.2"}');
  git(origin, 'add', 'package.json');
  commit();
  const first = git(origin, 'rev-parse', 'HEAD');
  git(origin, 'tag', 'v2.9.0');
  git(origin, '-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    'tag', '-a', '2.8.8', '-m', 'annotated release', first);
  commit();
  const head = git(origin, 'rev-parse', 'HEAD');
  git(dir, 'clone', '-q', '--no-tags', origin, cwd);
  const run = (command, env) => execFileSync(process.execPath, [script, command], {
    cwd, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GITHUB_OUTPUT: '', ...env }
  }).trim();
  const resolve = env => Object.fromEntries(run('resolve', env).split(/\r?\n/).map(line => line.split('=')));
  const missing = { RELEASE_TAG: '2.8.9' };
  assert.deepEqual(resolve(missing), { version: '2.8.9', tag: '2.8.9', sha: head });
  assert.equal(resolve({ ...missing, RELEASE_SHA: first }).sha, first);
  const annotated = { RELEASE_TAG: '2.8.8' };
  assert.equal(resolve(annotated).sha, first);
  assert.equal(resolve({ ...annotated, RELEASE_SHA: first }).sha, first);
  assert.throws(() => resolve({ ...annotated, RELEASE_SHA: head }), /different commit/);
  assert.deepEqual(resolve({ RELEASE_VERSION: '2.9.0' }), { version: '2.9.0', tag: 'v2.9.0', sha: first });
  git(cwd, 'tag', 'personal-2.9.3');
  assert.equal(resolve({ RELEASE_LEVEL: 'minor' }).version, '2.9.1');
  assert.equal(resolve({ RELEASE_LEVEL: 'minor', PERSONAL_BUILD: 'true' }).version, '2.9.4');
  assert.equal(resolve({ RELEASE_VERSION: 'v2.9.0', RELEASE_TEST: 'true' }).sha, head);
  assert.throws(() => resolve({ RELEASE_TAG: 'v2.9.0', RELEASE_SHA: head }), /different commit/);
  assert.throws(() => resolve({ RELEASE_VERSION: '../bad' }), /numeric version/);
  assert.throws(() => run('tag', { RELEASE_TAG: 'v2.9.0', RELEASE_SHA: head }), /Refusing/);

  const config = join(cwd, 'app/src-tauri/tauri.conf.json');
  mkdirSync(join(cwd, 'app/src-tauri'), { recursive: true });
  writeFileSync(config, '{"bundle":{},"plugins":{"updater":{"endpoints":["https://example.org/latest.json"]}}}');
  run('stamp', { RELEASE_VERSION: 'v2.8.9', TAURI_SIGNING_PUBLIC_KEY: '' });
  const tauri = JSON.parse(readFileSync(config));
  assert.equal(tauri.version, '2.8.9');
  assert.equal(JSON.parse(readFileSync(join(cwd, 'package.json'))).version, tauri.version);
  assert.equal(tauri.bundle.createUpdaterArtifacts, false);
  assert.deepEqual(tauri.plugins.updater.endpoints, []);
  run('stamp', { RELEASE_VERSION: '2.8.9', TAURI_SIGNING_PUBLIC_KEY: 'fixture' });
  const signed = JSON.parse(readFileSync(config));
  assert.equal(signed.bundle.createUpdaterArtifacts, true);
  assert.equal(signed.plugins.updater.pubkey, 'fixture');
  assert.deepEqual(signed.plugins.updater.endpoints, []);
});
