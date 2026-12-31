import { createLimiter } from '../utils/map-limit';

/** Commands of which only one may run in a repository at a time: removing a
 *  stash by its index, and staging, which holds git's index.lock. */
export type TurnOf = 'stash' | 'stage';

/** Lets the commands of one kind run one after another, in the order they were
 *  asked for. Shared by every GitService of a repository: the sidebar and the
 *  graph panel each own one. */
export class CommandTurns {
  private static readonly queues = new Map<string, ReturnType<typeof createLimiter>>();

  constructor(private readonly repoKey: string) {}

  run<T>(kind: TurnOf, command: () => Promise<T>): Promise<T> {
    const key = `${this.repoKey}\0${kind}`;
    let queue = CommandTurns.queues.get(key);
    if (!queue) CommandTurns.queues.set(key, queue = createLimiter(1));
    return queue(command);
  }
}
