import { applyChanges, commitChanges, type CommitChanges } from '../git/commit-changes';
import type { Commit, CommitGraphData } from '../git/types';
import type { ExtensionMessage } from './message-bus';

// Used by the webview too, so this module must stay free of vscode and Node
// imports.

/** A list of commits on its way to the webview: what changed since another one. */
interface SentCommits extends CommitChanges {
  /** Its number. */
  list: number;
  /** The number of the list it follows from; 0 for none, as the first does. */
  since: number;
}

/** A log on its way to the webview. */
type SentLog = Omit<CommitGraphData, 'commits'> & { commits: SentCommits };

type Sent<M> =
  M extends { type: 'logData' } ? { type: 'logData'; payload: SentLog }
    : M extends { payload: { logData: CommitGraphData } } ? Omit<M, 'payload'> & { payload: Omit<M['payload'], 'logData'> & { logData: SentLog } }
      : M;

/** An ExtensionMessage as it travels: with its log packed. */
export type SentMessage = Sent<ExtensionMessage>;

/**
 * Packs the logs for one webview. A refresh, a fold or more history brings
 * mostly the commits it already has: those go as the rows they were in.
 */
export class LogSender {
  private list = 0;
  private commits: readonly Commit[] | null = null;

  /** The webview starts over, or lost a list: send the next one whole. */
  reset(): void {
    this.commits = null;
  }

  pack(msg: ExtensionMessage): SentMessage {
    switch (msg.type) {
      case 'logData': return { ...msg, payload: this.packLog(msg.payload) };
      case 'worktreeRows': return { ...msg, payload: { ...msg.payload, logData: this.packLog(msg.payload.logData) } };
      case 'fullRefresh': return { ...msg, payload: { ...msg.payload, logData: this.packLog(msg.payload.logData) } };
      case 'headMoved': return { ...msg, payload: { ...msg.payload, logData: this.packLog(msg.payload.logData) } };
      default: return msg;
    }
  }

  private packLog(log: CommitGraphData): SentLog {
    const since = this.commits ? this.list : 0;
    const changes = commitChanges(this.commits ?? [], log.commits);
    this.commits = log.commits;
    return { ...log, commits: { ...changes, list: ++this.list, since } };
  }
}

/** Unpacks what a LogSender sent. It has to get every log, also one that isn't
 *  shown: the next may follow from it. */
export class LogReceiver {
  private list = 0;
  private commits: readonly Commit[] = [];

  /** Null for a log that follows from one that didn't arrive. */
  unpack(msg: SentMessage): ExtensionMessage | null {
    switch (msg.type) {
      case 'logData': {
        const payload = this.unpackLog(msg.payload);
        return payload && { ...msg, payload };
      }
      case 'worktreeRows': {
        const logData = this.unpackLog(msg.payload.logData);
        return logData && { ...msg, payload: { ...msg.payload, logData } };
      }
      case 'fullRefresh': {
        const logData = this.unpackLog(msg.payload.logData);
        return logData && { ...msg, payload: { ...msg.payload, logData } };
      }
      case 'headMoved': {
        const logData = this.unpackLog(msg.payload.logData);
        return logData && { ...msg, payload: { ...msg.payload, logData } };
      }
      default: return msg;
    }
  }

  private unpackLog(log: SentLog): CommitGraphData | null {
    const { since, list } = log.commits;
    if (since !== 0 && since !== this.list) return null;
    const commits = applyChanges(since === 0 ? [] : this.commits, log.commits);
    this.list = list;
    this.commits = commits;
    return { ...log, commits };
  }
}
