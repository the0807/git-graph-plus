import type { FlowTopic } from './types';

/** The name `git flow <type> finish` takes for `branch`: the branch without
 *  its leading prefix. Only a leading prefix is dropped, never the same text
 *  further in (`feature/x-feature/y`). */
export function flowShortName(branch: string, { prefix }: Pick<FlowTopic, 'prefix'>): string {
  return prefix && branch.startsWith(prefix) ? branch.slice(prefix.length) : branch;
}
