import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const numeric = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const commit = /^[0-9a-f]{40}$/;

function parts(input) {
  const match = numeric.exec(input);
  if (!match) throw Error('Expected a numeric version such as 2.8.9 or v2.8.9');
  const numbers = match.slice(1).map(Number);
  if (!numbers.every(Number.isSafeInteger)) throw Error('Version component too large');
  return numbers;
}

export function bump(base, level) {
  const [a, b, c] = parts(base);
  switch (level) {
    case 'current': return [a, b, c].join('.');
    case 'minor': return [a, b, c + 1].join('.');
    case 'small': return [a, b + 1, 0].join('.');
    case 'major': return [a, (Math.floor(b / 10) + 1) * 10, 0].join('.');
    case 'version': return [a + 1, 0, 0].join('.');
    default: throw Error('Unknown release level');
  }
}

function tagCommit(tag) {
  const ref = 'refs/tags/' + tag;
  if (!git('tag', '--list', tag)) {
    if (!git('remote').split('\n').includes('origin') || !git('ls-remote', '--refs', 'origin', ref)) return;
    git('fetch', '--no-tags', 'origin', ref + ':' + ref);
  }
  return git('rev-parse', '--verify', ref + '^{commit}');
}

export function resolve(env) {
  const level = env.RELEASE_LEVEL || 'current';
  const override = env.RELEASE_VERSION?.trim();
  const explicitTag = env.RELEASE_TAG?.trim();
  const requested = explicitTag || override;
  const base = read('package.json').version;
  const versions = [base, ...git('tag', '--list').split('\n').filter(t => numeric.test(t))];
  if (env.PERSONAL_BUILD === 'true') {
    const personal = git('tag', '--list', 'personal-*').split('\n');
    versions.push(...personal.map(tag => tag.slice('personal-'.length)).filter(tag => numeric.test(tag)));
  }
  versions.sort((x, y) => {
    const a = parts(x), b = parts(y);
    return b[0] - a[0] || b[1] - a[1] || b[2] - a[2];
  });
  let tag = requested || bump(level === 'current' ? base : versions[0], level);
  const version = parts(tag).join('.');
  if (override && parts(override).join('.') !== version) throw Error('Version and tag disagree');
  const sha = env.RELEASE_SHA?.trim();
  if (sha && !commit.test(sha)) throw Error('Expected a full commit SHA');
  const head = git('rev-parse', 'HEAD');
  if (env.RELEASE_TEST === 'true') return { version, tag, sha: head };

  let tagged = tagCommit(tag);
  if (!tagged && !explicitTag) {
    const alternate = tag.startsWith('v') ? version : 'v' + version;
    tagged = tagCommit(alternate);
    if (tagged) tag = alternate;
  }
  if (tagged && sha && tagged !== sha) throw Error('Existing tag points to a different commit');
  const source = tagged || sha || head;
  if (git('rev-parse', '--verify', source + '^{commit}') !== source) throw Error('Invalid release source');
  if (!tagged && sha) git('merge-base', '--is-ancestor', sha, head);
  return { version, tag, sha: source };
}

function stamp(env) {
  const version = parts(env.RELEASE_VERSION).join('.');
  for (const path of ['package.json', 'app/src-tauri/tauri.conf.json']) {
    const config = read(path);
    config.version = version;
    if (path.endsWith('tauri.conf.json')) {
      config.bundle.createUpdaterArtifacts = Boolean(env.TAURI_SIGNING_PUBLIC_KEY);
      if (env.TAURI_SIGNING_PUBLIC_KEY) config.plugins.updater.pubkey = env.TAURI_SIGNING_PUBLIC_KEY;
      // Signing artifacts alone does not publish a latest.json feed.
      config.plugins.updater.endpoints = [];
    }
    writeFileSync(path, JSON.stringify(config, null, 2) + '\n');
  }
}

function ensureTag({ RELEASE_TAG: tag, RELEASE_SHA: sha, GITHUB_REPOSITORY: repo }) {
  parts(tag);
  if (!commit.test(sha)) throw Error('Expected a full commit SHA');
  const existing = tagCommit(tag);
  if (existing && existing !== sha) throw Error('Refusing to move an existing release tag');
  if (!existing) execFileSync('gh', ['api', '--method', 'POST', 'repos/' + repo + '/git/refs',
    '-f', 'ref=refs/tags/' + tag, '-f', 'sha=' + sha], { stdio: 'inherit' });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  switch (process.argv[2]) {
    case 'resolve': {
      const result = resolve(process.env);
      for (const [name, value] of Object.entries(result)) {
        console.log(name + '=' + value);
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, name + '=' + value + '\n');
      }
      break;
    }
    case 'stamp': stamp(process.env); break;
    case 'tag': ensureTag(process.env); break;
    default: throw Error('Expected resolve, stamp or tag');
  }
}
