import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import { createServer } from 'http';
import type { AddressInfo } from 'net';
import { resolve } from 'path';
import type { WebviewMessage } from '../../../src/utils/message-bus';
import { deactivate, start } from '../main';
import type { FrameTask } from '../protocol';
import { isViewMessage } from '../view-messages';
import { fakeOrca } from './fake-orca';
import { HOST_ID, type Place } from './machines';

// Every action of the graph tab once, through the worker and real git. Each
// kind of place runs them in its own test file, so that they run side by side.

type ActionType = WebviewMessage['type'];

/** Actions not run here, and why. */
const NOT_RUN: Partial<Record<ActionType, string>> = {
  installGitFlow: 'installs a program; see install-git-flow.test.ts',
  openExternalDiff: 'starts the user\'s own diff program',
  lfsLock: 'needs an LFS server',
  lfsUnlock: 'needs an LFS server',
  revealInExplorer: 'opens a window on this computer; see reveal-file.test.ts',
  revealWorktree: 'opens a window on this computer; see reveal-file.test.ts',
  commitAmendFixup: 'the same path as commitFixup and commitSquash with another prefix',
  openScmView: 'see main.test.ts',
  openExtensionSettings: 'see main.test.ts',
  showNotification: 'see main.test.ts',
  worktreeAddModalRequest: 'only opens a modal; see sidebar-session.test.ts',
  showTagDetails: 'only opens a modal',
};

/** Which button to press, or `done` for the rest. */
type Answer = (task: FrameTask) => string | null;

/** Runs every action on each of the places; Windows has none for some kinds. */
export function testActions(places: Place[]): void {
  if (places.length) describe.each(places)('every action, through the worker, on $name', testActionsOn);
  else describe.skip('every action, through the worker', () => { it('needs a local sh', () => {}); });
}

function testActionsOn({ hostId, viewHost = hostId, machine, options }: Place): void {
  const { git: runGit, commit, join, write, read, exists, hasFlow } = machine;
  const head = (path: string) => runGit(path, ['rev-parse', 'HEAD']).trim();
  const currentBranch = (path: string) => runGit(path, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const ran = new Set<string>();
  let root: string;
  let repo: string;
  let origin: string;
  beforeEach(() => {
    root = machine.makeRoot();
    repo = machine.join(root, 'repo');
    origin = machine.join(root, 'origin.git');
    machine.initRepo(repo);
    commit(repo, 'one', { 'a.txt': 'one\n' });
    runGit(root, ['clone', '-q', '--bare', repo, origin]);
    runGit(repo, ['remote', 'add', 'origin', origin]);
    runGit(repo, ['fetch', '-q', 'origin']);
    runGit(repo, ['branch', '-q', '-u', 'origin/main']);
  });
  afterEach(async () => {
    deactivate();
    await machine.remove(root);
  });

  async function open(answer: Answer = task => (task.kind === 'ask' ? null : 'done'), settings: Record<string, string> = {}) {
    const orca = fakeOrca([{ id: 'w1', path: repo, hostId }], { sshServers: { [HOST_ID]: 'server' } }, { autoRefresh: false, ...settings });
    await start(orca.api, options);
    await orca.request('p', 'gg.open', { session: 's', repo, folder: repo, ...(hostId !== 'local' && { host: viewHost }), language: 'en', theme: 'dark' });
    // As the app does when it starts; what is to be shown waits for it.
    await orca.send('p', 's', { type: 'getBranches' });
    await vi.waitFor(() => expect(orca.messages('s').some(m => m.type === 'branchData')).toBe(true), { timeout: 20_000 });
    const tasks: FrameTask[] = [];
    let seq = 1;
    /** Runs an action to its end, and gives the errors it showed. */
    async function attempt(message: WebviewMessage): Promise<string[]> {
      ran.add(message.type);
      const before = orca.messages('s').length;
      const noticesBefore = orca.eventsOf('gg.notify').length;
      await orca.send('p', 's', message);
      const mine = ++seq;
      const answered = new Set<number>();
      await vi.waitFor(async () => {
        const fresh = orca.messages('s').slice(before) as unknown as Array<{ type: string; id: number; seq: number; task: FrameTask }>;
        for (const { type, id, task } of fresh) {
          if (type !== 'gg.task' || answered.has(id)) continue;
          answered.add(id);
          tasks.push(task);
          await orca.request('p', 'gg.answer', { session: 's', id, answer: answer(task) });
        }
        expect(fresh.some(m => m.type === 'gg.done' && m.seq === mine)).toBe(true);
      }, { timeout: 20_000, interval: 20 });
      return [
        ...orca.messages('s').slice(before).filter(m => m.type === 'error').map(m => String(m.payload?.message)),
        ...orca.eventsOf('gg.notify').slice(noticesBefore).filter(n => n.level === 'error').map(n => n.message),
      ];
    }
    const act = async (message: WebviewMessage) => expect(await attempt(message), message.type).toEqual([]);
    /** Asks for something to show; the answer is all that comes back. */
    const look = async (message: WebviewMessage) => { seq++; await orca.send('p', 's', message); };
    return { ...orca, act, look, attempt, tasks };
  }

  const git = (...args: string[]) => runGit(repo, args).trim();
  const subjects = (ref = 'HEAD') => git('log', '--format=%s', ref).split('\n');
  const branches = () => git('branch', '--format=%(refname:short)').split('\n');

  it('branches', async () => {
    const { act } = await open();
    await act({ type: 'createBranch', payload: { name: 'topic', checkout: true } });
    expect(currentBranch(repo)).toBe('topic');
    commit(repo, 'on topic', { 'b.txt': 'b\n' });
    await act({ type: 'checkout', payload: { ref: 'main' } });
    await act({ type: 'merge', payload: { branch: 'topic', noFf: true } });
    expect(subjects()).toHaveLength(3);
    await act({ type: 'renameBranch', payload: { oldName: 'topic', newName: 'renamed' } });
    await act({ type: 'deleteBranch', payload: { name: 'renamed' } });
    git('branch', 'merged');
    const merge = head(repo);
    const plan = { kind: 'reset', action: 'merge', message: git('reflog', '-1', '--format=%gs'), mode: 'keep', branch: 'main', from: merge, to: git('rev-parse', 'HEAD^1'), pushedTo: null } as const;
    await act({ type: 'undo', payload: { plan } });
    expect(subjects()).toEqual(['one']);
    git('reset', '-q', '--hard', merge);
    await act({ type: 'deleteBranches', payload: { branches: [{ name: 'merged', hash: head(repo) }] } });
    expect(branches()).toEqual(['main']);
    await act({ type: 'reset', payload: { ref: 'HEAD~1', mode: 'hard' } });
    expect(subjects()).toEqual(['one']);
  });

  it('rebase, also by dragging, and fast-forward', async () => {
    git('checkout', '-q', '-b', 'topic');
    commit(repo, 'on topic', { 'b.txt': 'b\n' });
    git('branch', 'dragged');
    git('checkout', '-q', 'main');
    commit(repo, 'on main', { 'c.txt': 'c\n' });
    git('checkout', '-q', 'topic');
    const { act } = await open();
    await act({ type: 'rebase', payload: { onto: 'main' } });
    expect(subjects()).toEqual(['on topic', 'on main', 'one']);
    await act({ type: 'dragRebase', payload: { source: 'dragged', target: 'main' } });
    expect(subjects('dragged')).toEqual(['on topic', 'on main', 'one']);
    await act({ type: 'dragMerge', payload: { source: 'topic', target: 'main', mode: 'no-ff' } });
    expect(subjects('main')).toContain('on topic');
    git('push', '-q', 'origin', 'main');
    git('checkout', '-q', '-B', 'main', 'main~1');
    await act({ type: 'fastForward', payload: { local: 'main', remote: 'origin/main' } });
    expect(git('rev-parse', 'main')).toBe(git('rev-parse', 'origin/main'));
  });

  it('interactive rebase', async () => {
    const base = head(repo);
    const [first, second, third] = ['first', 'second', 'third'].map(name => commit(repo, name, { [`${name}.txt`]: name }));
    const { act, tasks } = await open(task => (task.kind === 'ask' ? task.buttons[0] : 'done'));
    await act({
      type: 'interactiveRebase', payload: {
        base, todos: [
          { action: 'pick', hash: third, subject: 'third' },
          { action: 'reword', hash: first, subject: 'first', message: 'first, reworded' },
          { action: 'drop', hash: second, subject: 'second' },
        ],
      },
    });
    expect(subjects()).toEqual(['first, reworded', 'third', 'one']);
    // Orca gives the plugin no terminal: the command is offered instead.
    await act({ type: 'runClassicRebase', payload: { base } });
    expect(tasks).toMatchObject([{ kind: 'ask' }, { kind: 'copy', text: expect.stringContaining(`rebase -i ${base.slice(0, 7)}`) as string }]);
  });

  it('commits', async () => {
    const { act } = await open();
    git('checkout', '-q', '-b', 'other');
    const picked = commit(repo, 'picked', { 'p.txt': 'p\n' });
    git('checkout', '-q', 'main');
    await act({ type: 'cherryPick', payload: { commit: picked } });
    expect(subjects()).toEqual(['picked', 'one']);
    await act({ type: 'revert', payload: { commit: head(repo) } });
    expect(exists(join(repo, 'p.txt'))).toBe(false);
    await act({ type: 'amendCommit', payload: { message: 'amended' } });
    expect(subjects()[0]).toBe('amended');
    const target = commit(repo, 'target', { 'a.txt': 'two\n' });
    write(join(repo, 'a.txt'), 'three\n');
    git('add', '-A');
    await act({ type: 'commitFixup', payload: { commit: target } });
    write(join(repo, 'a.txt'), 'four\n');
    git('add', '-A');
    await act({ type: 'commitSquash', payload: { commit: target } });
    expect(subjects().slice(0, 2)).toEqual(['squash! target', 'fixup! target']);
    await act({ type: 'reverseCommitChanges', payload: { commit: head(repo), file: 'a.txt' } });
    expect(read(join(repo, 'a.txt'))).toBe('three\n');
  });

  it('remotes, push, pull and fetch', async () => {
    const other = join(root, 'other');
    runGit(root, ['clone', '-q', origin, other]);
    runGit(other, ['config', 'user.name', 'O']);
    runGit(other, ['config', 'user.email', 'o@example.com']);
    commit(other, 'from other', { 'o.txt': 'o\n' });
    runGit(other, ['tag', 'nightly']);
    runGit(other, ['push', '-q', 'origin', 'main', 'nightly']);
    runGit(repo, ['tag', 'nightly']);
    const replaceTags = [{ name: 'nightly', from: head(repo), to: head(other) }];
    const { act, tasks } = await open();
    await act({ type: 'fetch', payload: { remote: 'origin' } });
    expect(runGit(repo, ['rev-parse', 'nightly']).trim()).toBe(replaceTags[0].from);
    await act({ type: 'fetch', payload: { remote: 'origin', replaceTags } });
    expect(runGit(repo, ['rev-parse', 'nightly']).trim()).toBe(replaceTags[0].to);
    expect(subjects('origin/main')[0]).toBe('from other');
    await act({ type: 'pull', payload: { remote: 'origin', branch: 'main' } });
    expect(subjects()[0]).toBe('from other');
    commit(repo, 'mine');
    await act({ type: 'push', payload: { remote: 'origin', branch: 'main' } });
    expect(runGit(origin, ['log', '-1', '--format=%s', 'main']).trim()).toBe('mine');

    await act({ type: 'createBranch', payload: { name: 'shared', checkout: true, publish: true } });
    expect(git('rev-parse', '--abbrev-ref', 'shared@{u}')).toBe('origin/shared');
    await act({ type: 'setUpstream', payload: { branch: 'shared', remote: 'origin', remoteBranch: 'main' } });
    expect(git('rev-parse', '--abbrev-ref', 'shared@{u}')).toBe('origin/main');
    await act({ type: 'deleteRemoteBranch', payload: { remote: 'origin', name: 'shared' } });
    expect(git('ls-remote', '--heads', 'origin')).not.toContain('shared');

    await act({ type: 'addRemote', payload: { name: 'second', url: 'https://example.com/o/a.git' } });
    await act({ type: 'setRemoteUrl', payload: { name: 'second', url: 'https://example.com/o/b.git' } });
    expect(git('remote', 'get-url', 'second')).toBe('https://example.com/o/b.git');
    await act({ type: 'createBranch', payload: { name: 'picked', publish: true, publishRemote: 'origin' } });
    expect(git('rev-parse', '--abbrev-ref', 'picked@{u}')).toBe('origin/picked');
    await act({ type: 'openRemoteInBrowser', payload: { remote: 'second' } });
    git('remote', 'set-url', 'second', 'https://github.com/o/b.git');
    await act({ type: 'createPullRequest', payload: { branch: 'feat', remote: 'second' } });
    expect(tasks.at(-1)).toMatchObject({ kind: 'openExternal', url: 'https://github.com/o/b/pull/new/feat' });
    await act({ type: 'removeRemote', payload: { name: 'second' } });
    expect(git('remote')).toBe('origin');
  });

  it('pipelines: run again and cancel, with the login git keeps where the repository is', async () => {
    const posts: string[] = [];
    const server = createServer((req, res) => {
      const known = req.headers.authorization === 'Bearer kept';
      if (known && req.method === 'POST') posts.push(req.url!);
      res.writeHead(!known ? 401 : req.method === 'POST' ? 201 : 200, { 'Content-Type': 'application/json' });
      res.end(req.url!.includes('/actions/runs?') ? JSON.stringify({ total_count: 1, workflow_runs: [{
        id: 7, run_number: 3, name: 'CI', status: 'completed', conclusion: 'failure', head_branch: 'main', head_sha: head(repo), event: 'push',
        display_title: 'one', html_url: 'https://example.com', created_at: '2026-01-01T00:00:00Z', run_started_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:01:00Z', actor: { login: 'ann' },
      }] }) : '{}');
    });
    await new Promise<void>(done => { server.listen(0, '127.0.0.1', done); });
    try {
      git('remote', 'add', 'forge', `http://127.0.0.1:${(server.address() as AddressInfo).port}/o/r.git`);
      git('config', '--add', 'credential.helper', '');
      git('config', '--add', 'credential.helper', '!f() { if [ "$1" = get ]; then echo username=ann; echo password=kept; fi; }; f');
      const { act, look, messages } = await open(undefined, { repoLinkHosts: '{"127.0.0.1":"github"}' });
      await look({ type: 'getPipelines', payload: { remote: 'forge' } });
      await vi.waitFor(() => expect(messages('s').filter(m => m.type === 'pipelinesData').at(-1)?.payload).toMatchObject({ state: 'ready', login: null, runs: [{ id: '7', state: 'failed' }] }), { timeout: 20_000 });
      await act({ type: 'rerunPipeline', payload: { remote: 'forge', runId: '7', scope: 'failed' } });
      await act({ type: 'cancelPipeline', payload: { remote: 'forge', runId: '7' } });
      await act({ type: 'changeJob', payload: { remote: 'forge', runId: '7', jobId: '5', action: 'rerun' } });
      expect(posts).toEqual(['/api/v3/repos/o/r/actions/runs/7/rerun-failed-jobs', '/api/v3/repos/o/r/actions/runs/7/cancel', '/api/v3/repos/o/r/actions/jobs/5/rerun']);
      await act({ type: 'connectPipelines', payload: { how: 'retry' } });
      await look({ type: 'getBranchRequests', payload: { branches: [{ remote: 'forge', branch: 'main' }] } });
      await vi.waitFor(() => expect(messages('s').filter(m => m.type === 'branchRequests').at(-1)?.payload).toMatchObject({ branches: [{ remote: 'forge', branch: 'main' }] }), { timeout: 20_000 });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('tags', async () => {
    const { act } = await open();
    const onRemote = () => git('ls-remote', '--tags', '--refs', 'origin').split('\n').filter(Boolean).map(l => l.split('/').at(-1));
    await act({ type: 'createTag', payload: { name: 'v1', message: 'first' } });
    await act({ type: 'pushTag', payload: { name: 'v1', remote: 'origin' } });
    expect(onRemote()).toEqual(['v1']);
    await act({ type: 'createTag', payload: { name: 'v2' } });
    await act({ type: 'pushAllTags', payload: { remote: 'origin' } });
    expect(onRemote()).toEqual(['v1', 'v2']);
    await act({ type: 'deleteRemoteTag', payload: { name: 'v1', remote: 'origin' } });
    await act({ type: 'deleteTag', payload: { name: 'v2' } });
    expect([onRemote(), git('tag')]).toEqual([['v2'], 'v1']);

    // A new tag with its commit, to one remote; then gone from both.
    git('commit', '--allow-empty', '-m', 'unpushed');
    const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
    await act({ type: 'createTag', payload: { name: 'v3', message: 'annotated', ref: head(repo), push: { remote: 'origin', commitsFirst: { branch, toUpstream: false } } } });
    expect(git('ls-remote', 'origin', `refs/heads/${branch}`)).toContain(head(repo));
    expect(onRemote()).toEqual(['v2', 'v3']);
    await act({ type: 'deleteTag', payload: { name: 'v3', deleteRemote: { remote: 'origin' } } });
    expect([onRemote(), git('tag')]).toEqual([['v2'], 'v1']);
  });

  it('stashes', async () => {
    const { act, messages } = await open();
    const change = (text: string) => write(join(repo, 'a.txt'), text);
    const top = () => git('rev-parse', 'stash@{0}');
    const list = () => git('stash', 'list').split('\n').filter(Boolean);
    change('stashed\n');
    await act({ type: 'stashSave', payload: { message: 'wip' } });
    expect(list()).toHaveLength(1);
    await act({ type: 'openStashInMultiDiff', payload: { index: 0, hash: top(), message: 'wip' } });
    expect(messages('s').filter(m => m.type === 'revealCommit').map(m => m.payload)).toMatchObject([{ hash: top(), fullscreen: true }]);
    await act({ type: 'stashApply', payload: { hash: top() } });
    expect(read(join(repo, 'a.txt'))).toBe('stashed\n');
    git('checkout', '-q', '--', 'a.txt');
    await act({ type: 'restoreStashFiles', payload: { hash: top(), index: 0, paths: ['a.txt'] } });
    expect(read(join(repo, 'a.txt'))).toBe('stashed\n');
    git('reset', '-q', '--hard');
    await act({ type: 'stashApply', payload: { hash: top(), drop: true } });
    expect(list()).toEqual([]);
    await act({ type: 'stashSave', payload: { message: 'again' } });
    await act({ type: 'stashBranch', payload: { hash: top(), name: 'from-stash' } });
    expect(currentBranch(repo)).toBe('from-stash');
    await act({ type: 'stashSave', payload: { message: 'last' } });
    await act({ type: 'stashDrop', payload: { hash: top() } });
    expect(list()).toEqual([]);
  });

  it('worktrees', async () => {
    const { act, state, calls } = await open();
    const path = join(root, 'wt');
    await act({ type: 'worktreeAdd', payload: { path, newBranch: 'in-wt' } });
    expect(currentBranch(path)).toBe('in-wt');
    git('push', '-q', '-u', 'origin', 'in-wt');
    const pushed = runGit(repo, ['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'on the remote']).trim();
    git('push', '-q', 'origin', `${pushed}:in-wt`);
    git('update-ref', 'refs/remotes/origin/in-wt', head(repo));
    await act({ type: 'pull', payload: { worktreeBranch: 'in-wt' } });
    expect([head(path), currentBranch(repo)]).toEqual([pushed, 'main']);
    runGit(path, ['reset', '-q', '--hard', 'HEAD~1']);
    await act({ type: 'fastForward', payload: { local: 'in-wt', remote: 'origin/in-wt', noCheckout: true } });
    expect(head(path)).toBe(pushed);
    state.workspaces.push({ id: 'w2', path, hostId });
    await act({ type: 'openWorktreeInNewWindow', payload: { path } });
    expect(calls).toContainEqual(['workspace.open', { workspaceId: 'w2' }]);
    await act({ type: 'worktreeRemove', payload: { path, deleteBranch: 'in-wt' } });
    expect([exists(path), branches()]).toEqual([false, ['main']]);
  });

  it('conflicts', async () => {
    git('checkout', '-q', '-b', 'theirs');
    commit(repo, 'theirs', { 'a.txt': 'theirs\n' });
    git('checkout', '-q', 'main');
    commit(repo, 'ours', { 'a.txt': 'ours\n' });
    const { act, attempt, calls } = await open();
    // The conflict itself is shown in the graph, or as an error.
    await attempt({ type: 'merge', payload: { branch: 'theirs' } });
    expect(git('ls-files', '-u')).not.toBe('');
    await act({ type: 'openConflictFile', payload: { file: 'a.txt' } });
    expect(calls).toContainEqual(['editor.open', { workspaceId: 'w1', path: 'a.txt' }]);
    await act({ type: 'abortOperation' });
    expect(git('status', '--porcelain')).toBe('');
    await attempt({ type: 'merge', payload: { branch: 'theirs' } });
    write(join(repo, 'a.txt'), 'both\n');
    await act({ type: 'stageFile', payload: { file: 'a.txt' } });
    await act({ type: 'continueOperation' });
    expect(git('log', '-1', '--format=%P').split(' ')).toHaveLength(2);
  });

  it('bisect', async () => {
    const good = head(repo);
    for (let i = 0; i < 6; i++) commit(repo, `c${i}`);
    const { act } = await open();
    await act({ type: 'bisectStart', payload: { bad: 'HEAD', good } });
    await act({ type: 'bisectGood', payload: {} });
    await act({ type: 'bisectSkip', payload: {} });
    await act({ type: 'bisectBad', payload: {} });
    await act({ type: 'bisectReset' });
    expect(currentBranch(repo)).toBe('main');
    expect(exists(join(repo, '.git', 'BISECT_LOG'))).toBe(false);
  });

  it.skipIf(!hasFlow)('Git Flow', async () => {
    const { act } = await open();
    await act({ type: 'flowInit', payload: { workflow: 'classic', branches: { production: 'main', develop: 'develop' }, prefixes: { feature: 'feature/', release: 'release/', hotfix: 'hotfix/' }, versionTagPrefix: 'v' } });
    await act({ type: 'flowAction', payload: { flowType: 'feature', action: 'start', name: 'x' } });
    expect(currentBranch(repo)).toBe('feature/x');
    commit(repo, 'in feature');
    await act({ type: 'flowAction', payload: { flowType: 'feature', action: 'finish', name: 'x' } });
    expect(branches()).toEqual(['develop', 'main']);
  });

  it('files, copying and the identity', async () => {
    const second = commit(repo, 'two', { 'a.txt': 'two\n' });
    const { act, tasks, calls, ...orca } = await open();
    await act({ type: 'openFile', payload: { file: 'a.txt' } });
    expect(calls).toContainEqual(['editor.open', { workspaceId: 'w1', path: 'a.txt' }]);
    // Not offered in Orca, which has no way to ask for a preview.
    await act({ type: 'openPreview', payload: { file: 'a.txt' } });
    await act({ type: 'openDiff', payload: { file: 'a.txt', target: { hash: second } } });
    expect(orca.messages('s').filter(m => m.type === 'showFileDiff').map(m => m.payload)).toEqual([{ file: 'a.txt' }]);
    await act({ type: 'copyToClipboard', payload: { text: 'abc' } });
    await act({ type: 'copyFilePath', payload: { file: 'a.txt' } });
    await act({ type: 'openExternalUrl', payload: { url: 'https://example.com/x?q=a%26b' } });
    await act({ type: 'saveCommitPatch', payload: { hash: second } });
    expect(tasks).toMatchObject([
      { kind: 'copy', text: 'abc' }, { kind: 'copy', text: join(repo, 'a.txt') },
      { kind: 'openExternal', url: 'https://example.com/x?q=a%26b' }, { kind: 'saveAs', name: expect.stringMatching(/\.patch$/) as string },
    ]);
    const saved = tasks.at(-1) as Extract<FrameTask, { kind: 'saveAs' }>;
    expect(Buffer.from(saved.base64, 'base64').toString()).toContain('+two');
    await act({ type: 'setUserDetails', payload: { scope: 'local', name: 'New Name', email: 'new@example.com' } });
    expect(git('config', '--local', 'user.name')).toBe('New Name');
    await act({ type: 'removeUserDetails', payload: { scope: 'local' } });
    expect(git('config', '--local', '--get-regexp', '^core\\.')).not.toContain('New Name');
    // The button is hidden in Orca; asked anyway, it answers that none was picked.
    await act({ type: 'pickFolder', payload: { requestId: 'r' } });
  });

  it('pins a branch to the left of the graph', async () => {
    commit(repo, 'two');
    const { look, ...orca } = await open();
    const lastLog = () => orca.messages('s').filter(m => m.type === 'logData').at(-1)?.payload;
    await look({ type: 'getLog', payload: {} });
    await vi.waitFor(() => expect(lastLog()).toMatchObject({ pinnedBranches: [] }), { timeout: 20_000 });
    await look({ type: 'setPinnedBranches', payload: { branches: ['refs/heads/main'] } });
    await vi.waitFor(() => expect(lastLog()).toMatchObject({ pinnedBranches: ['refs/heads/main'] }), { timeout: 20_000 });
  });

  it('leaves none out', () => {
    const source = readFileSync(resolve(__dirname, '../../../src/utils/message-bus.ts'), 'utf8')
      .replace(/\r\n/g, '\n'); // as git checks it out on Windows
    const all = [...source.slice(source.indexOf('export type WebviewMessage =')).split(/;\n\n|\n\n/)[0].matchAll(/\| \{ type: '(\w+)'/g)].map(m => m[1]);
    expect(all.length).toBeGreaterThan(100);
    const known = (type: string) => ran.has(type) || isViewMessage(type) || type in NOT_RUN || (!hasFlow && type.startsWith('flow'));
    expect(all.filter(type => !known(type))).toEqual([]);
    expect(Object.keys(NOT_RUN).filter(type => ran.has(type) || !all.includes(type))).toEqual([]);
  });
}
