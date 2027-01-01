import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);
vi.mock('../../../utils/package-manager', async orig => ({ ...await orig<object>(), installCommand: () => install }));

import { setHostActions } from '../../../host/host-actions';
import { vscodeHostActions } from '../../../host/vscode-host-actions';
import { ForgeError } from '../../../pipelines/http';
import type { ConnectHow } from '../../../pipelines/types';
import { V } from './handlers.vscode-mock';
import { useHandlerHarness } from './handlers.helpers';

let install: string | null;
const { h, send } = useHandlerHarness();

describe('pipelines handlers', () => {
  it('answers a request that failed with why', async () => {
    h.ctxMocks.pipelines.jobs.mockRejectedValueOnce(new ForgeError('forbidden', 'x'));
    h.ctxMocks.pipelines.log.mockRejectedValueOnce(new Error('x'));
    await send({ type: 'getPipelineJobs', payload: { requestId: 'a', remote: 'origin', runId: '1' } });
    h.ctxMocks.pipelines.attempts.mockRejectedValueOnce(new ForgeError('offline', 'x'));
    await send({ type: 'getRunAttempts', payload: { requestId: 'c', remote: 'origin', runId: '1', latest: 2 } });
    await send({ type: 'getJobLog', payload: { requestId: 'b', remote: 'origin', jobId: '1' } });
    expect(h.posted).toEqual([
      { type: 'pipelineJobs', payload: { requestId: 'a', jobs: [], graph: null, failed: 'forbidden' } },
      { type: 'runAttempts', payload: { requestId: 'c', attempts: [], failed: 'offline' } },
      { type: 'jobLog', payload: { requestId: 'b', log: null, failed: 'failed' } },
    ]);
  });

  it('says a job\'s rerun or cancel is done only once the forge took it', async () => {
    const message = { type: 'changeJob', payload: { remote: 'origin', runId: '1', jobId: '5', action: 'cancel' } } as const;
    await send(message);
    expect(h.ctxMocks.pipelines.changeJob).toHaveBeenCalledWith('origin', '1', '5', 'cancel');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('changeJob');
    h.ctxMocks.postOperationComplete.mockClear();
    h.ctxMocks.pipelines.changeJob.mockRejectedValueOnce(new ForgeError('conflict', 'x'));
    await expect(send(message)).rejects.toThrow();
    expect(h.ctxMocks.postOperationComplete).not.toHaveBeenCalled();
  });

  it('says a rerun or cancel is done only once the forge took it', async () => {
    await send({ type: 'rerunPipeline', payload: { remote: 'origin', runId: '1', scope: 'failed' } });
    expect(h.ctxMocks.pipelines.rerun).toHaveBeenCalledWith('origin', '1', 'failed');
    expect(h.ctxMocks.postOperationComplete).toHaveBeenCalledWith('rerunPipeline');
    h.ctxMocks.postOperationComplete.mockClear();
    h.ctxMocks.pipelines.cancel.mockRejectedValueOnce(new ForgeError('conflict', 'x'));
    await expect(send({ type: 'cancelPipeline', payload: { remote: 'origin', runId: '1' } })).rejects.toThrow();
    expect(h.ctxMocks.postOperationComplete).not.toHaveBeenCalled();
  });
});

describe('connectPipelines', () => {
  const runInTerminal = vi.fn();
  const githubSession = vi.fn(async () => 'token');
  beforeEach(() => {
    install = 'brew install glab';
    setHostActions({ ...vscodeHostActions, runInTerminal, githubSession });
  });
  const connect = (how: ConnectHow) => send({ type: 'connectPipelines', payload: { how } });

  it('installs the program, or signs in to it, in a terminal', async () => {
    h.ctxMocks.pipelines.missing = { cli: 'glab', host: 'gitlab.com' };
    // The user runs one after the other, before anything looked again.
    await connect('install');
    await connect('login');
    expect(runInTerminal.mock.calls.map(c => c[2] as string)).toEqual(['brew install glab', 'glab auth login --hostname gitlab.com']);
  });

  it('opens the download page without a package manager', async () => {
    install = null;
    h.ctxMocks.pipelines.missing = { cli: 'gh', host: 'github.com' };
    await connect('install');
    expect(V.openExternal).toHaveBeenCalledWith({ value: 'https://cli.github.com' });
    expect(runInTerminal).not.toHaveBeenCalled();
  });

  it('runs nothing once connected', async () => {
    h.ctxMocks.pipelines.missing = null;
    await connect('login');
    expect(runInTerminal).not.toHaveBeenCalled();
  });

  it('looks again after signing in, but not when the user closed the prompt', async () => {
    await connect('sign-in');
    expect(githubSession).toHaveBeenCalledWith(true);
    expect(h.ctxMocks.pipelines.reconnect).toHaveBeenCalledTimes(1);
    githubSession.mockRejectedValueOnce(new Error('User did not consent to login.'));
    await connect('sign-in');
    expect(h.ctxMocks.pipelines.reconnect).toHaveBeenCalledTimes(1);
  });
});
