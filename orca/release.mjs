// Makes the commit an Orca release tag points to, and pushes it as that tag.
//   node orca/release.mjs [version] [--push <remote>]
// Run `npm run build:orca` first. Without --push it only checks that the commit
// can be made. No branch, index or file of the working tree is touched.
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { absoluteLinks, rootManifest, treeProblems } from './release-tree.mjs';

const BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };

/** Runs git in `repo` and returns its output, trimmed. */
const git = (repo, args, { env = {}, input } = {}) =>
  execFileSync('git', args, { cwd: repo, env: { ...process.env, ...env }, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();

const readJson = (...path) => JSON.parse(readFileSync(join(...path), 'utf8'));

function writeTree(repo, manifest, head) {
  const dir = mkdtempSync(join(tmpdir(), 'ggp-release-index-'));
  try {
    // An index of its own, so the user's stays as it is. Without line ending
    // conversion, which would make the files differ by machine.
    const run = (args, input) => git(repo, ['-c', 'core.autocrlf=false', ...args], { env: { GIT_INDEX_FILE: join(dir, 'index') }, input });
    const add = (path, text) => {
      const blob = run(['hash-object', '-w', '--stdin'], `${text}\n`);
      run(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
    };
    run(['read-tree', '--empty']);
    run(['add', '--force', '--', 'dist-orca']);
    run(['rm', '--quiet', '--cached', '--', 'dist-orca/orca-plugin.json']);
    add('orca-plugin.json', JSON.stringify(rootManifest(manifest), null, 2));
    add('README.md', absoluteLinks(run(['show', `${head}:README.md`]), manifest.repository, head));
    add('LICENSE', run(['show', `${head}:LICENSE`]));
    return run(['write-tree']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `git ls-tree -r -l -z`: `<mode> <type> <object> <size>\t<path>`, a submodule's size being `-`. */
const listTree = (repo, tree) => git(repo, ['ls-tree', '-r', '-l', '-z', tree]).split('\0').filter(Boolean).map(line => {
  const [info, path] = line.split('\t');
  const [mode, , , size] = info.split(/ +/);
  return { mode, path, size: Number(size) || 0 };
});

/**
 * Makes the commit of a version from HEAD and dist-orca/. The same source and
 * build give the same commit, so a release can be run again.
 * @returns {string} its hash
 */
export function createRelease(repo, version) {
  const source = JSON.parse(git(repo, ['show', 'HEAD:package.json'])).version;
  if (source !== version) throw new Error(`package.json has version ${source}, not ${version}`);
  const manifest = readJson(repo, 'dist-orca', 'orca-plugin.json');
  if (manifest.version !== version) throw new Error(`dist-orca is a build of version ${manifest.version}, not ${version}`);

  const head = git(repo, ['rev-parse', 'HEAD']);
  const tree = writeTree(repo, manifest, head);
  const problems = treeProblems(listTree(repo, tree));
  if (problems.length) throw new Error(`Orca's directory would not take this:\n${problems.join('\n')}`);

  const date = git(repo, ['show', '-s', '--format=%cI', head]);
  const message = ['-m', `release: v${version}`, '-m', `Built from ${manifest.repository}/tree/${head}`];
  return git(repo, ['commit-tree', tree, '-p', head, ...message], {
    env: {
      GIT_AUTHOR_NAME: BOT.name, GIT_AUTHOR_EMAIL: BOT.email, GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_NAME: BOT.name, GIT_COMMITTER_EMAIL: BOT.email, GIT_COMMITTER_DATE: date,
    },
  });
}

/**
 * Pushes the commit as the tag of its version. Orca keeps a listed version for
 * good, so a tag that is there already is never moved.
 * @returns {'pushed' | 'exists'}
 */
export function pushRelease(repo, remote, version, commit) {
  const ref = `refs/tags/v${version}`;
  if (!git(repo, ['ls-remote', remote, ref])) {
    git(repo, ['push', '--quiet', remote, `${commit}:${ref}`]);
    return 'pushed';
  }
  git(repo, ['fetch', '--quiet', '--no-tags', '--depth=1', remote, ref]);
  const treeOf = name => git(repo, ['rev-parse', `${name}^{tree}`]);
  if (treeOf('FETCH_HEAD') !== treeOf(commit)) throw new Error(`v${version} is on ${remote} already, with other files. Release a new version instead.`);
  return 'exists';
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repo = dirname(dirname(fileURLToPath(import.meta.url)));
  const args = process.argv.slice(2);
  const push = args.indexOf('--push');
  const remote = push < 0 ? null : args.splice(push, 2)[1];
  const version = args[0] ?? readJson(repo, 'package.json').version;
  try {
    if (push >= 0 && !remote) throw new Error('--push needs a remote');
    const commit = createRelease(repo, version);
    console.log(remote ? `v${version} ${commit} ${pushRelease(repo, remote, version, commit)}` : `v${version} ${commit}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
