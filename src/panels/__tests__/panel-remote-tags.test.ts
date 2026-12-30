import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({ window: { createOutputChannel: () => ({ appendLine: vi.fn(), dispose: vi.fn() }) } }));

import type { BranchData } from '../../git/types';
import type { ExtensionMessage } from '../../utils/message-bus';
import { PanelRemoteTags, type RemoteTagsHost } from '../panel-remote-tags';

type Answer = Awaited<ReturnType<RemoteTagsHost['gitService']['tagsOnRemotes']>>;
type Refs = Pick<BranchData, 'tags' | 'remotes'>;

const refs = (tags: Record<string, string>, remotes = ['origin']): Refs => ({
  tags: Object.entries(tags).map(([name, hash]) => ({ name, hash, isAnnotated: false })),
  remotes: remotes.map(name => ({ name, fetchUrl: `/${name}`, pushUrl: `/${name}` })),
});
const answer = (compared: string[], on: Record<string, string[] | null>): Answer =>
  ({ compared, remotes: Object.entries(on).map(([remote, tags]) => ({ remote, tags })) });
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('PanelRemoteTags', () => {
  let read: ReturnType<typeof vi.fn<(remotes: readonly string[]) => Promise<Answer>>>;
  let posted: Array<Record<string, string[]>>;
  let remoteTags: PanelRemoteTags;

  beforeEach(() => {
    read = vi.fn(async () => answer(['v1', 'mine'], { origin: ['v1'] }));
    posted = [];
    remoteTags = new PanelRemoteTags({
      gitService: { tagsOnRemotes: read },
      post: (msg: ExtensionMessage) => {
        if (msg.type === 'remoteTags') posted.push(Object.fromEntries(msg.payload.remotes.map(r => [r.remote, r.tags])));
      },
    });
  });

  const open = async () => {
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b' }));
    await flush();
  };

  it('asks once when the graph opens, and not on a refresh that changes no tag', async () => {
    await open();
    await open();
    expect(read).toHaveBeenCalledTimes(1);
    expect(posted).toEqual([{ origin: ['v1'] }]);
  });

  it('asks nothing without tags or without a remote', async () => {
    remoteTags.onRefs(refs({}));
    remoteTags.onRefs(refs({ v1: 'a' }, []));
    remoteTags.onPushed();
    await flush();
    expect(read).not.toHaveBeenCalled();
  });

  it('asks for a tag not seen before, after a push, and with the refresh after a change', async () => {
    await open();
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b', v2: 'c' }));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    remoteTags.onPushed();
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    remoteTags.expectChange();
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b', v2: 'c' }));
    await flush();
    expect(read).toHaveBeenCalledTimes(4);
  });

  it('takes the mark off a tag that moved before the remotes answer', async () => {
    await open();
    let release!: (value: Answer) => void;
    read.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    remoteTags.onRefs(refs({ v1: 'moved', mine: 'b' }));
    expect(posted.at(-1)).toEqual({ origin: [] });
    release(answer(['v1', 'mine'], { origin: [] }));
    await flush();
    expect(posted.at(-1)).toEqual({ origin: [] });
  });

  it('forgets a deleted tag, and asks for it when it is made again elsewhere', async () => {
    await open();
    remoteTags.onRefs(refs({ mine: 'b' }));
    expect(posted.at(-1)).toEqual({ origin: [] });
    expect(read).toHaveBeenCalledTimes(1);
    read.mockResolvedValue(answer(['v1', 'mine'], { origin: [] }));
    remoteTags.onRefs(refs({ v1: 'elsewhere', mine: 'b' }));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(posted.at(-1)).toEqual({ origin: [] });
  });

  it('forgets a tag deleted during a look', async () => {
    let release!: (value: Answer) => void;
    read.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b' }));
    remoteTags.onRefs(refs({ mine: 'b' }));
    read.mockResolvedValue(answer(['mine'], { origin: [] }));
    release(answer(['v1', 'mine'], { origin: ['v1'] }));
    await flush();
    expect(posted.at(-1)).toEqual({ origin: [] });
    remoteTags.onRefs(refs({ v1: 'elsewhere', mine: 'b' }));
    await flush();
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('keeps what a remote had when it does not answer, and does not ask it on every refresh', async () => {
    await open();
    read.mockResolvedValue(answer(['v1', 'mine'], { origin: null, fork: null }));
    remoteTags.expectChange();
    await open();
    await open();
    expect(read).toHaveBeenCalledTimes(2);
    expect(posted.at(-1)).toEqual({ origin: ['v1'] });
  });

  it('asks a remote just added', async () => {
    await open();
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b' }, ['origin', 'fork']));
    await flush();
    expect(read.mock.calls).toEqual([[['origin']], [['origin', 'fork']]]);
  });

  it('forgets a removed remote', async () => {
    await open();
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b' }, []));
    expect(posted.at(-1)).toEqual({});
  });

  it('looks again for what was asked during a look', async () => {
    let release!: (value: Answer) => void;
    read.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
    remoteTags.onRefs(refs({ v1: 'a' }));
    remoteTags.onPushed();
    expect(read).toHaveBeenCalledTimes(1);
    release(answer(['v1'], { origin: [] }));
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(posted.at(-1)).toEqual({ origin: ['v1'] });
  });

  it.each([
    ['answer', (settle: { resolve: (v: Answer) => void }) => settle.resolve(answer(['old'], { origin: ['old'] }))],
    ['failure', (settle: { reject: (e: Error) => void }) => settle.reject(new Error('gone'))],
  ])('drops the %s of a repository the panel left, and asks for the new one', async (_, finish) => {
    let settle!: { resolve: (v: Answer) => void; reject: (e: Error) => void };
    read.mockReturnValueOnce(new Promise((resolve, reject) => { settle = { resolve, reject }; }));
    remoteTags.onRefs(refs({ old: 'a' }));
    remoteTags.reset();
    remoteTags.onRefs(refs({ v1: 'a', mine: 'b' }));
    finish(settle);
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
    expect(posted).toEqual([{}, { origin: ['v1'] }]);
  });

  it('tells a webview that starts again what is known', async () => {
    remoteTags.onWebviewReady();
    expect(posted).toEqual([]);
    await open();
    remoteTags.onWebviewReady();
    expect(posted).toEqual([{ origin: ['v1'] }, { origin: ['v1'] }]);
  });
});
