import type { GitService } from '../git-service';
import type { BranchInfo } from '../types';

/** Replaces GitService's private exec so a test can answer each git call. */
export function mockExec(service: GitService, fn: (args: string[]) => Promise<string>): void {
  (service as unknown as { exec: (args: string[]) => Promise<string> }).exec = fn;
}

export function branch(name: string, over: Partial<BranchInfo> = {}): BranchInfo {
  return { name, current: false, ahead: 0, behind: 0, hash: 'abc1234', ...over };
}
