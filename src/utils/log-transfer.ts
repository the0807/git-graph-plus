import { packCommits, unpackCommits, type CommitColumns } from '../git/commit-columns';
import type { CommitGraphData } from '../git/types';
import type { ExtensionMessage } from './message-bus';

// Used by the webview too, so this module must stay free of vscode and Node
// imports.

/** A log on its way to the webview. */
export type SentLog = Omit<CommitGraphData, 'commits'> & { commits: CommitColumns };

type Sent<M> =
  M extends { type: 'logData' } ? { type: 'logData'; payload: SentLog }
    : M extends { payload: { logData: CommitGraphData } } ? Omit<M, 'payload'> & { payload: Omit<M['payload'], 'logData'> & { logData: SentLog } }
      : M;

/** An ExtensionMessage as it travels: with its log packed. */
export type SentMessage = Sent<ExtensionMessage>;

const packLog = (log: CommitGraphData): SentLog => ({ ...log, commits: packCommits(log.commits) });
const unpackLog = (log: SentLog): CommitGraphData => ({ ...log, commits: unpackCommits(log.commits) });

export function packMessage(msg: ExtensionMessage): SentMessage {
  switch (msg.type) {
    case 'logData': return { ...msg, payload: packLog(msg.payload) };
    case 'worktreeRows': return { ...msg, payload: { ...msg.payload, logData: packLog(msg.payload.logData) } };
    case 'fullRefresh': return { ...msg, payload: { ...msg.payload, logData: packLog(msg.payload.logData) } };
    case 'headMoved': return { ...msg, payload: { ...msg.payload, logData: packLog(msg.payload.logData) } };
    default: return msg;
  }
}

export function unpackMessage(msg: SentMessage): ExtensionMessage {
  switch (msg.type) {
    case 'logData': return { ...msg, payload: unpackLog(msg.payload) };
    case 'worktreeRows': return { ...msg, payload: { ...msg.payload, logData: unpackLog(msg.payload.logData) } };
    case 'fullRefresh': return { ...msg, payload: { ...msg.payload, logData: unpackLog(msg.payload.logData) } };
    case 'headMoved': return { ...msg, payload: { ...msg.payload, logData: unpackLog(msg.payload.logData) } };
    default: return msg;
  }
}
