import type { FlowConfig, FlowTopic } from '../types';

export type FlowFinishStep =
  | { kind: 'merge' | 'checkout'; target: string }
  | { kind: 'tag'; tag: string }
  | { kind: 'sync'; target: string; child: string }
  | { kind: 'delete' };

/** What finishing a branch does, in order. `name` is the branch without its prefix. */
export function flowFinishSteps(config: FlowConfig, topic: FlowTopic, name: string): FlowFinishStep[] {
  const target = topic.parent;
  const steps: FlowFinishStep[] = [{ kind: 'merge', target }];
  if (topic.tagPrefix !== null) steps.push({ kind: 'tag', tag: topic.tagPrefix + name });
  const children = config.bases.filter(base => base.parent === target && base.autoUpdate);
  steps.push(...children.map(child => ({ kind: 'sync' as const, target, child: child.name })), { kind: 'delete' });
  // A sync ends on the synced branch, which its own step says.
  if (!children.length) steps.push({ kind: 'checkout', target });
  return steps;
}
