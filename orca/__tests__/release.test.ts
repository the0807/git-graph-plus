import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import nls from '../../package.nls.json';
import pkg from '../../package.json';
import { createManifest } from '../manifest.mjs';
import { createRelease, pushRelease } from '../release.mjs';
import { absoluteLinks, rootManifest, treeProblems } from '../release-tree.mjs';

/** Every string in a value, however deep. */
const strings = (value: unknown): string[] => (typeof value === 'string' ? [value]
  : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);

describe('rootManifest', () => {
  it('points every file it names into dist-orca/', () => {
    const manifest = createManifest(pkg, nls);
    const isFile = (text: string) => /^[\w./-]+\.(png|html|mjs|js)$/.test(text);
    const before = strings(manifest).filter(isFile);
    expect(before.length).toBeGreaterThan(9);
    expect(strings(rootManifest(manifest)).filter(isFile)).toEqual(before.map(file => `dist-orca/${file}`));
    expect(strings(rootManifest(manifest)).filter(s => !isFile(s))).toEqual(strings(manifest).filter(s => !isFile(s)));
  });
});

describe('absoluteLinks', () => {
  const absolute = (text: string) => absoluteLinks(text, 'https://github.com/o/r', 'abc');

  it('points images and files of the repository to its commit', () => {
    expect(absolute('![A](resources/a.png) [log](CHANGELOG.md#x) <img src="./resources/b.gif" width="9">')).toBe(
      '![A](https://raw.githubusercontent.com/o/r/abc/resources/a.png) [log](https://github.com/o/r/blob/abc/CHANGELOG.md#x) '
      + '<img src="https://raw.githubusercontent.com/o/r/abc/resources/b.gif" width="9">',
    );
  });

  it('leaves other links as they are', () => {
    const text = '[a](https://x.dev/b.png) [b](#usage) <a href="https://x.dev">d</a> <a href="#top">e</a>';
    expect(absolute(text)).toBe(text);
  });

  it('leaves no link in the README to a file the release lacks', () => {
    const readme = absolute(readFileSync(join(__dirname, '../../README.md'), 'utf8'));
    expect(readme).toContain('https://raw.githubusercontent.com/o/r/abc/resources/main.gif');
    expect(readme.match(/(?:\]\(|(?:src|href)=")(?!https?:|#)[^)"]*/g)).toBeNull();
  });
});

describe('treeProblems', () => {
  const file = (path: string, size = 10, mode = '100644') => ({ mode, path, size });

  it('accepts sources, images and an executable script', () => {
    expect(treeProblems([file('src/a.ts'), file('a.gif'), file('LICENSE'), file('run.sh', 10, '100755')])).toEqual([]);
  });

  it.each(['font.ttf', 'font.OTF', 'a.zip', 'a.tar.gz', 'a.vsix', 'a.exe', 'a.dll', 'a.node', 'a.dylib', 'a.so', 'a.wasm'])('refuses %s', path => {
    expect(treeProblems([file(path)])).toEqual([expect.stringContaining(path)]);
  });

  it('refuses links and submodules', () => {
    expect(treeProblems([file('link', 1, '120000'), file('sub', 0, '160000')]))
      .toEqual([expect.stringMatching(/link.*symbolic link/), expect.stringMatching(/sub.*submodule/)]);
  });

  it('refuses too many files, and too much', () => {
    expect(treeProblems(Array.from({ length: 2000 }, (_, i) => file(`${i}.ts`)))).toEqual([]);
    expect(treeProblems(Array.from({ length: 2001 }, (_, i) => file(`${i}.ts`)))).toEqual(['2001 files, over 2000']);
    expect(treeProblems([file('a.png', 50 * 1024 * 1024 + 1)])).toEqual([expect.stringMatching(/over 50 MiB/)]);
  });
});

describe('a release', () => {
  let dir: string;
  let repo: string;
  let remote: string;
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ggp-release-'));
    repo = join(dir, 'repo');
    remote = join(dir, 'remote.git');
    git(dir, 'init', '-q', '--bare', remote);
    git(dir, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.name', 'Dev');
    git(repo, 'config', 'user.email', 'dev@example.com');
    git(repo, 'config', 'core.autocrlf', 'false');
    git(repo, 'remote', 'add', 'origin', remote);
    write('package.json', '{ "version": "1.2.3" }');
    write('.gitignore', 'dist-orca/\n');
    write('README.md', '![Graph](resources/main.png)\n');
    write('LICENSE', 'license\n');
    write('resources/main.png', 'image');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'source', '--author', 'Author <author@example.com>');
    write('dist-orca/orca-plugin.json', JSON.stringify({ version: '1.2.3', repository: 'https://github.com/o/r', main: 'worker.mjs', icon: 'icon.png', contributes: {} }));
    write('dist-orca/worker.mjs', 'export default 1;');
    write('dist-orca/icon.png', 'x');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is a commit on top of the source that holds just the built plugin, and touches nothing else', () => {
    write('LICENSE', 'edited\n');
    const before = [git(repo, 'rev-parse', 'HEAD'), git(repo, 'status', '--porcelain'), git(repo, 'for-each-ref')];
    const commit = createRelease(repo, '1.2.3');
    expect([git(repo, 'rev-parse', 'HEAD'), git(repo, 'status', '--porcelain'), git(repo, 'for-each-ref')]).toEqual(before);
    expect(git(repo, 'rev-parse', `${commit}^`)).toBe(before[0]);
    expect(git(repo, 'ls-tree', '-r', '--name-only', commit).split('\n'))
      .toEqual(['LICENSE', 'README.md', 'dist-orca/icon.png', 'dist-orca/worker.mjs', 'orca-plugin.json']);
    expect(JSON.parse(git(repo, 'show', `${commit}:orca-plugin.json`))).toMatchObject({ main: 'dist-orca/worker.mjs', icon: 'dist-orca/icon.png' });
    expect(git(repo, 'show', `${commit}:LICENSE`)).toBe('license');
    expect(git(repo, 'show', `${commit}:README.md`)).toBe(`![Graph](https://raw.githubusercontent.com/o/r/${before[0]}/resources/main.png)`);
    expect(git(repo, 'log', '-1', '--format=%s|%an <%ae>|%cn <%ce>|%b', commit))
      .toBe(`release: v1.2.3|Author <author@example.com>|Author <author@example.com>|Built from https://github.com/o/r/tree/${before[0]}`);
  });

  it('is the same commit when made again', () => {
    expect(createRelease(repo, '1.2.3')).toBe(createRelease(repo, '1.2.3'));
  });

  it("is refused for another version than the source's or the build's", () => {
    expect(() => createRelease(repo, '1.2.4')).toThrow(/package\.json.*1\.2\.3/);
    write('dist-orca/orca-plugin.json', JSON.stringify({ version: '1.2.2' }));
    expect(() => createRelease(repo, '1.2.3')).toThrow(/dist-orca.*1\.2\.2/);
  });

  it('is refused when the directory would not take a file of the build', () => {
    write('dist-orca/font.ttf', 'x');
    expect(() => createRelease(repo, '1.2.3')).toThrow(/dist-orca\/font\.ttf/);
  });

  it('is pushed as a tag only, once', () => {
    const commit = createRelease(repo, '1.2.3');
    expect(pushRelease(repo, 'origin', '1.2.3', commit)).toBe('pushed');
    expect(git(remote, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(`refs/tags/v1.2.3 ${commit}`);
    expect(pushRelease(repo, 'origin', '1.2.3', commit)).toBe('exists');
  });

  it('takes a tag with the same files as its own, and never replaces another', () => {
    const commit = createRelease(repo, '1.2.3');
    const tree = git(repo, 'rev-parse', `${commit}^{tree}`);
    const same = git(repo, 'commit-tree', tree, '-m', 'made elsewhere');
    git(repo, 'push', '-q', 'origin', `${same}:refs/tags/v1.2.3`);
    expect(pushRelease(repo, 'origin', '1.2.3', commit)).toBe('exists');
    write('dist-orca/worker.mjs', 'export default 2;');
    expect(() => pushRelease(repo, 'origin', '1.2.3', createRelease(repo, '1.2.3'))).toThrow(/v1\.2\.3 .*other files/);
    expect(git(remote, 'rev-parse', 'v1.2.3')).toBe(same);
  });
});

it('the npm script runs it', () => {
  expect(JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')).scripts['release:orca']).toBe('node orca/release.mjs');
});

it('the workflow can publish again after a part of it failed: a store that has the version is passed over', () => {
  const workflow = readFileSync(join(__dirname, '../../.github/workflows/release.yml'), 'utf8');
  const publishes = workflow.split('\n').filter(line => /run: npx \S+ publish/.test(line));
  expect(publishes).toHaveLength(2);
  for (const line of publishes) expect(line).toContain('--skip-duplicate');
});
