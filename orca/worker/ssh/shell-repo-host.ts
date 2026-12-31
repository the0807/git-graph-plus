import { posix } from 'path';
import { env as editor } from '../vscode';
import { parseGitVersion } from '../../../src/git/git-binary';
import { GitError } from '../../../src/git/git-error';
import { gitArgs, PINNED_GIT_ENV } from '../../../src/git/git-process';
import { DEFAULT_MAX_BUFFER_BYTES, gitOutput, overflowError, timeoutError } from '../../../src/git/git-run-output';
import type { FileInfo, RepoHost } from '../../../src/git/repo-host';
import { text, type StringKey } from '../strings';
import { shellQuote as q } from './quote';
import { ConnectionLostError, RemoteOverflowError, RemoteTimeoutError } from './remote-shell';
import type { RemoteRun, ShellPool } from './shell-pool';

export class NoGitOnServerError extends Error {}
export class UnsupportedServerError extends Error {}

const FILE_TIMEOUT_MS = 30_000;
/** How long the gitdirs of a repository are taken to stay where they are. Every
 *  look at it, some seconds apart, starts with them. */
const GIT_DIRS_MS = 60_000;

/** What `stat` takes: GNU and busybox, or macOS and BSD. */
const STAT = { gnu: "-c '%s %Y'", bsd: "-f '%z %m'" };

/** What is said about a connection that ended while a command ran, or that
 *  could not be made. */
export interface ConnectionTexts { lost: StringKey; notConnected: StringKey; reason(err: ConnectionLostError): string }

const SERVER_TEXTS: ConnectionTexts = { lost: 'connectionLost', notConnected: 'notConnected', reason: err => err.stderr };

/** A repository's machine reached through a shell, a Unix one. */
export async function connectShellHost(id: string, pool: ShellPool, says = SERVER_TEXTS): Promise<RepoHost> {
  const run = (script: string, options: RemoteRun) => pool.run(script, options).catch((err: unknown) => {
    if (!(err instanceof ConnectionLostError)) throw err;
    const message = err.started ? text(says.lost, editor.language) : `${text(says.notConnected, editor.language)} ${says.reason(err)}`.trim();
    throw Object.assign(new ConnectionLostError(err.stderr, err.started, err.notFound, err.stdout), { message });
  });
  /** The stdout of a small script; rejects with its stderr when it fails. */
  const sh = async (script: string, stdin?: string): Promise<Buffer> => {
    const { code, stdout, stderr } = await run(script, { stdin, timeoutMs: FILE_TIMEOUT_MS, maxBytes: DEFAULT_MAX_BUFFER_BYTES });
    if (code !== 0) throw new Error(stderr.toString().trim() || `Failed with code ${code}`);
    return stdout;
  };

  const [system, home, flavor, versionText] = (await sh(
    `uname -s\nprintf '%s\\0' "$HOME"\nif stat ${STAT.gnu} / >/dev/null 2>&1; then echo gnu; else echo bsd; fi\ngit --version || true`,
  ).then(out => out.toString().match(/^(.*)\n([^\0]*)\0(gnu|bsd)\n([^]*)$/)?.slice(1))) ?? [];
  if (!system || /^(MINGW|MSYS|CYGWIN)/i.test(system)) throw new UnsupportedServerError(system);
  const version = parseGitVersion(versionText);
  if (!version) throw new NoGitOnServerError();
  const stat = STAT[flavor as keyof typeof STAT];

  const gitDirsOf = new Map<string, { at: number; dirs: Awaited<ReturnType<RepoHost['gitDirs']>> }>();

  // Files are often asked for several at a time (which operation is in
  // progress, ...): those go in one command, as each takes a round trip.
  // macOS' `stat -L` describes a dead link itself, hence the check in ggp_s.
  let questions: { line: string; answer(text: string): void; fail(err: unknown): void }[] = [];
  const ask = (line: string) => new Promise<string>((answer, fail) => {
    questions.push({ line, answer, fail });
    if (questions.length > 1) return;
    queueMicrotask(() => {
      const asked = questions;
      questions = [];
      sh(`ggp_e() { if [ -e "$1" ]; then echo 1; else echo; fi; }
ggp_s() { if [ -e "$1" ]; then stat -L ${stat} "$1" 2>/dev/null || echo; else echo; fi; }
ggp_l() { if [ -h "$1" ]; then printf 'link '; fi; stat ${stat} "$1" 2>/dev/null || echo; }
${asked.map(question => question.line).join('\n')}
true`).then(out => {
        const lines = out.toString().split('\n');
        asked.forEach((question, i) => question.answer(lines[i]));
      }).catch((err: unknown) => { for (const question of asked) question.fail(err); });
    });
  });
  const info = (answer: string): FileInfo | null => {
    const [, link, size, seconds] = /^(link )?(\d+) (\d+)$/.exec(answer) ?? [];
    return size === undefined ? null : { size: Number(size), mtimeMs: Number(seconds) * 1000, isSymbolicLink: link !== undefined };
  };

  return {
    id,
    ignoresCase: system === 'Darwin',
    home,
    path: posix,
    // `extraEnv` is about this machine (VS Code's askpass).
    runGit: async (args, { cwd, env, timeoutMs, stdin, maxBufferBytes = DEFAULT_MAX_BUFFER_BYTES, ...decoding }) => {
      const variables = Object.entries({ ...PINNED_GIT_ENV, ...env }).map(([name, value]) => q(`${name}=${value}`));
      // `exec`, so that the process that gets ended is git.
      const script = `cd ${q(cwd)} && exec env ${variables.join(' ')} git ${gitArgs(args).map(q).join(' ')}`;
      try {
        return gitOutput(args, await run(script, { stdin, timeoutMs, maxBytes: maxBufferBytes }), decoding);
      } catch (err) {
        if (err instanceof RemoteTimeoutError) throw timeoutError(args, timeoutMs);
        if (err instanceof RemoteOverflowError) throw overflowError(args, err.stream, maxBufferBytes);
        if (err instanceof ConnectionLostError) throw new GitError(err.message, null, args);
        throw err;
      }
    },
    gitVersion: () => Promise.resolve(version),
    gitDirs: async repoPath => {
      const known = gitDirsOf.get(repoPath);
      if (known && Date.now() - known.at < GIT_DIRS_MS) return known.dirs;
      // As resolveGitDirs reads them, in one round trip.
      const out = await sh(`r=${q(repoPath)}; g=$r/.git; t=
if [ -f "$g" ]; then t=$(sed -n '1s/^gitdir:[[:space:]]*//p' "$g"); fi
case $t in '') ;; /*) g=$t ;; *) g=$r/$t ;; esac
printf '%s\\0' "$g"
if [ -d "$g" ]; then echo 1; fi
printf '\\0'
if [ -f "$g/commondir" ]; then cat "$g/commondir"; fi`);
      const [dir, exists, common] = out.toString().split('\0');
      const gitDir = posix.normalize(dir);
      const dirs = { gitDir, commonDir: common.trim() ? posix.resolve(gitDir, common.trim()) : gitDir };
      // A folder without one can become a repository.
      if (exists.trim()) gitDirsOf.set(repoPath, { at: Date.now(), dirs });
      return dirs;
    },
    exists: async path => (await ask(`ggp_e ${q(path)}`)) === '1',
    stat: async path => info(await ask(`ggp_s ${q(path)}`)),
    lstat: async path => info(await ask(`ggp_l ${q(path)}`)),
    // Not every macOS has `realpath`.
    realPath: async path => (await sh(`p=${q(path)}
if [ -d "$p" ]; then cd "$p" && pwd -P
elif [ -e "$p" ]; then cd ${q(posix.dirname(path))} && printf '%s/%s\\n' "$(pwd -P)" ${q(posix.basename(path))}
else echo "$p: No such file" >&2; false; fi`)).toString().slice(0, -1),
    readFile: path => sh(`cat ${q(path)}`),
    readLink: async path => (await sh(`readlink -n ${q(path)}`)).toString(),
    writeFile: async (path, content) => { await sh(`cat > ${q(path)}`, content); },
    appendFile: async (path, content) => { await sh(`cat >> ${q(path)}`, content); },
    removeFile: async path => { await sh(`rm ${q(path)}`); },
    makeDir: async path => { await sh(`mkdir -p ${q(path)}`); },
    gitFolders: async (folder, { maxDepth, skip }) => {
      const heavy = [...skip].filter(name => name !== '.git').map(name => `-o -name ${q(name)}`).join(' ');
      // Unreadable folders make it fail, with the rest found.
      const out = await sh(`cd ${q(folder)} 2>/dev/null || exit 0
find . -mindepth 2 -maxdepth ${maxDepth + 1} -name .git -print0 -prune -o -mindepth 1 \\( -name '.*' ${heavy} \\) -prune 2>/dev/null
true`);
      const found = out.toString().split('\0').filter(Boolean).map(path => posix.join(folder, posix.dirname(path)));
      const all = new Set(found);
      const isInside = (path: string) => {
        for (let above = posix.dirname(path); above.length > folder.length; above = posix.dirname(above)) if (all.has(above)) return true;
        return false;
      };
      return found.filter(path => !isInside(path));
    },
  };
}
