import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, type ConnectDeps } from '../credentials';
import { ForgeError, type RequestOptions } from '../http';
import type { ForgeErrorKind } from '../types';
import { projectFor } from '../project';

const github = projectFor('git@github.com:o/r.git')!;
const gitlab = projectFor('git@gitlab.com:g/r.git')!;

/** Which login the forge lets in; '' stands for no login. */
let accepts: string[];
let refusal: ForgeErrorKind;
let asked: string[];
let deps: ConnectDeps;
/** Whether to count the whole page too. */
let counted: boolean;

beforeEach(() => {
  accepts = [];
  refusal = 'unauthorized';
  asked = [];
  counted = false;
  deps = {
    githubSession: vi.fn(async () => null),
    runCli: vi.fn(async () => 'missing' as const),
    savedLogin: vi.fn(async () => null),
    createRequest: () => async (url: string, { auth }: RequestOptions) => {
      const login = Object.entries(auth ?? {}).flat().join(' ');
      // Beside the few latest runs, a login is tried on.
      if (!url.includes('per_page=50') || counted) asked.push(login);
      if (accepts.includes(login)) return `${url} as ${login}`;
      throw new ForgeError(login ? refusal : 'not-found', 'no');
    },
  };
});

describe('connect', () => {
  it('takes the first login the forge accepts, and asks for no more', async () => {
    deps.githubSession = vi.fn(async () => 'session');
    deps.runCli = vi.fn(async () => ({ code: 0, stdout: 'cli\n', stderr: '' }));
    deps.savedLogin = vi.fn(async () => ({ username: 'u', password: 'saved' }));
    const order = ['session', 'cli', 'saved'].map(token => `Authorization Bearer ${token}`);
    for (const [i, login] of order.entries()) {
      accepts = [login];
      asked = [];
      const connection = await connect(github, deps);
      expect(asked).toEqual(order.slice(0, i + 1));
      if (!('send' in connection)) throw new Error('not connected');
      expect(connection.missing).toBeNull();
      expect(await connection.send({ method: 'GET', path: '/repos/o/r/actions/runs' })).toBe(`https://api.github.com/repos/o/r/actions/runs as ${login}`);
    }
    expect(deps.githubSession).toHaveBeenCalledWith(false);
    expect(deps.runCli).toHaveBeenCalledWith('gh', ['auth', 'token', '--hostname', 'github.com']);
  });

  it('goes on past a login of another account, which sees no such repository', async () => {
    deps.githubSession = async () => 'other';
    deps.savedLogin = async () => ({ username: 'u', password: 'saved' });
    accepts = ['Authorization Bearer saved'];
    refusal = 'not-found';
    expect(await connect(github, deps)).toMatchObject({ missing: null });
  });

  it('shows a public GitHub repository without a login', async () => {
    accepts = [''];
    // What would show the logs too.
    expect(await connect(github, deps)).toMatchObject({ missing: { cli: 'gh', installed: false, canSignIn: true } });
  });

  it('says what is missing when nothing lets it in', async () => {
    expect(await connect(github, deps)).toEqual({ cli: 'gh', installed: false, canSignIn: true });
    deps.runCli = async () => ({ code: 1, stdout: '', stderr: 'not logged in' });
    deps.githubSession = null;
    expect(await connect(github, deps)).toEqual({ cli: 'gh', installed: true, canSignIn: false });
    asked = [];
    expect(await connect(gitlab, deps)).toEqual({ cli: 'glab', installed: true, canSignIn: false });
    expect(asked).toEqual(['']);
  });

  it('shows a public GitLab project without a login, but not the page a server has people sign in on', async () => {
    const missing = { cli: 'glab', installed: false, canSignIn: false };
    const answers = async (answer: () => string) => {
      deps.createRequest = () => async () => answer();
      const connection = await connect(gitlab, deps);
      return 'send' in connection ? connection.missing : 'disconnected';
    };
    expect(await answers(() => '[]')).toEqual(missing);
    expect(await answers(() => '<!DOCTYPE html>')).toBe('disconnected');
    for (const kind of ['not-found', 'forbidden', 'failed', 'offline'] as const) {
      expect(await answers(() => { throw new ForgeError(kind, 'no'); }), kind).toBe('disconnected');
    }
    expect(await answers(() => { throw new ForgeError('rate-limited', 'no'); })).toEqual(missing);
  });

  it('offers no VS Code sign-in on another GitHub than github.com', async () => {
    const server = projectFor('https://git.corp/o/r', { 'git.corp': 'github' })!;
    expect(await connect(server, deps)).toMatchObject({ canSignIn: false });
    expect(deps.githubSession).not.toHaveBeenCalled();
  });

  it('reports a login that works but may not see the repository', async () => {
    deps.githubSession = async () => 'session';
    refusal = 'forbidden';
    await expect(connect(github, deps)).rejects.toMatchObject({ kind: 'forbidden' });
  });

  it('stops at once when the forge is away or wants a rest', async () => {
    deps.githubSession = async () => 'session';
    for (const kind of ['offline', 'rate-limited'] as const) {
      refusal = kind;
      asked = [];
      await expect(connect(github, deps)).rejects.toMatchObject({ kind });
      expect(asked).toHaveLength(1);
    }
  });

  it('still says how to sign in when the forge wants a rest from those without a login', async () => {
    deps.createRequest = () => async () => { throw new ForgeError('rate-limited', 'no'); };
    const connection = await connect(github, deps);
    if (!('send' in connection)) throw new Error('not connected');
    expect(connection.missing).toMatchObject({ cli: 'gh' });
    await expect(connection.send({ method: 'GET', path: '/x' })).rejects.toMatchObject({ kind: 'rate-limited' });
  });

  it('lets glab send GitLab\'s requests once it is signed in', async () => {
    const runCli = vi.fn(async (_: string, args: string[]) => ({ code: 0, stdout: args[0] === 'api' ? 'HTTP/2.0 200 OK\r\n\r\nbody' : '', stderr: '' }));
    const connection = await connect(gitlab, { ...deps, runCli });
    if (!('send' in connection)) throw new Error('not connected');
    expect(await connection.send({ method: 'GET', path: '/x' })).toBe('body');
    expect(runCli.mock.calls[0]).toEqual(['glab', ['auth', 'status', '--hostname', 'gitlab.com']]);
    expect(asked).toEqual([]);
  });

  it('tries a saved GitLab login both ways GitLab takes one', async () => {
    deps.savedLogin = async () => ({ username: 'u', password: 'pat' });
    accepts = ['PRIVATE-TOKEN pat'];
    expect(await connect(gitlab, deps)).toMatchObject({ missing: null });
    expect(asked).toEqual(['Authorization Bearer pat', 'PRIVATE-TOKEN pat']);
  });

  it('tries a login on the list of runs, which then needs no request of its own', async () => {
    deps.githubSession = async () => 'session';
    accepts = ['Authorization Bearer session'];
    counted = true;
    const connected = async () => {
      const connection = await connect(github, deps);
      if (!('send' in connection)) throw new Error('not connected');
      asked = [];
      return connection;
    };
    const list = { method: 'GET', path: '/repos/o/r/actions/runs?per_page=50&page=1' } as const;
    const { send } = await connected();
    const few = { method: 'GET', path: '/repos/o/r/actions/runs?per_page=20&page=1' } as const;
    expect(await send(few)).toBe(`https://api.github.com${few.path} as ${accepts[0]}`);
    expect(await send(list)).toBe(`https://api.github.com${list.path} as ${accepts[0]}`);
    expect(asked).toEqual([]);
    // Only once: by the next time there may be new runs.
    await send(list);
    expect(asked).toHaveLength(1);

    const later = await connected();
    await later.send({ method: 'GET', path: '/x' });
    await later.send(list);
    expect(asked).toHaveLength(2);
  });

  it('asks the forge\'s program first while the editor is still starting, then the editor', async () => {
    vi.useFakeTimers();
    try {
      let answer: (token: string) => void = () => {};
      deps.githubSession = () => new Promise(resolve => { answer = resolve; });
      deps.runCli = vi.fn(async () => ({ code: 0, stdout: 'cli\n', stderr: '' }));
      accepts = ['Authorization Bearer cli'];
      const connecting = connect(github, deps);
      await vi.advanceTimersByTimeAsync(300);
      expect(asked).toEqual(['Authorization Bearer cli']);
      expect(await connecting).toMatchObject({ missing: null });

      asked = [];
      accepts = ['Authorization Bearer session'];
      const again = connect(github, deps);
      await vi.advanceTimersByTimeAsync(300);
      answer('session');
      expect(await again).toMatchObject({ missing: null });
      expect(asked).toEqual(['Authorization Bearer cli', 'Authorization Bearer session']);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it('goes on without the editor\'s account when the editor never answers', async () => {
    vi.useFakeTimers();
    try {
      deps.githubSession = () => new Promise(() => {});
      deps.runCli = vi.fn(async () => ({ code: 0, stdout: 'cli\n', stderr: '' }));
      accepts = ['Authorization Bearer cli'];
      const connecting = connect(github, deps);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await connecting).toMatchObject({ missing: null });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
