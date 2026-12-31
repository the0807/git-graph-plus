import { describe, expect, it } from 'vitest';
import { EVERY_FIELD } from '../../git/__tests__/every-field';
import type { BranchData, Commit } from '../../git/types';
import { LogReceiver, LogSender } from '../log-transfer';
import type { ExtensionMessage } from '../message-bus';

const commit = (hash: string): Commit => ({ ...EVERY_FIELD, hash });
const log = (...hashes: string[]): ExtensionMessage => ({ type: 'logData', payload: { commits: hashes.map(commit), hasMore: true } });

describe('a log on its way to the webview', () => {
  it('arrives as it was, in every message that has one', () => {
    const sender = new LogSender(), receiver = new LogReceiver();
    const logData = { commits: [commit('b'), commit('a')], hasMore: false };
    const branchData = { branches: [] } as unknown as BranchData;
    const messages: ExtensionMessage[] = [
      log('a'), { type: 'worktreeRows', payload: { logData } }, { type: 'fullRefresh', payload: { logData, branchData, showHead: 'tint' } },
      { type: 'headMoved', payload: { logData, branches: [], head: { detached: false, hash: 'a' } } }, { type: 'notGitRepo' }, log(),
    ];
    for (const msg of messages) expect(receiver.unpack(sender.pack(msg))).toEqual(msg);
  });

  it('takes only what is new, and the commits the webview has stay the same objects', () => {
    const sender = new LogSender(), receiver = new LogReceiver();
    const first = receiver.unpack(sender.pack(log('b', 'a')));
    const sent = sender.pack(log('c', 'b', 'a'));
    expect(sent.type === 'logData' && sent.payload.commits.added.subjects).toHaveLength(1);
    const next = receiver.unpack(sent);
    if (first?.type !== 'logData' || next?.type !== 'logData') throw new Error('no log');
    expect(next.payload.commits[1]).toBe(first.payload.commits[0]);
  });

  it('is refused when the one before it was lost, until it comes whole', () => {
    const sender = new LogSender(), receiver = new LogReceiver();
    receiver.unpack(sender.pack(log('a')));
    sender.pack(log('b', 'a'));
    expect(receiver.unpack(sender.pack(log('c', 'b', 'a')))).toBeNull();
    sender.reset();
    expect(receiver.unpack(sender.pack(log('c', 'b', 'a')))).toEqual(log('c', 'b', 'a'));
    // The webview was loaded again.
    expect(new LogReceiver().unpack(sender.pack(log('a')))).toBeNull();
  });
});
