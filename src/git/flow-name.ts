import type { FlowConfig, FlowType } from './types';

/** The branch prefix git-flow gives a flow type (`feature/`, ...). */
export function flowPrefix(config: FlowConfig, type: FlowType): string {
  switch (type) {
    case 'feature': return config.featurePrefix;
    case 'release': return config.releasePrefix;
    case 'hotfix': return config.hotfixPrefix;
  }
}

/** The name `git flow <type> finish` takes for `branch`: the branch without
 *  its leading prefix. Only a leading prefix is dropped, never the same text
 *  further in (`feature/x-feature/y`). */
export function flowShortName(branch: string, config: FlowConfig, type: FlowType): string {
  const prefix = flowPrefix(config, type);
  return prefix && branch.startsWith(prefix) ? branch.slice(prefix.length) : branch;
}
