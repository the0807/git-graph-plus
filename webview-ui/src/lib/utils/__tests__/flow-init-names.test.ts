import { describe, it, expect, beforeEach } from 'vitest';
import { flowInitBranches, flowInitNamesError, flowInitStartPoint } from '../flow-init-names';
import { branchStore } from '../../stores/branches.svelte';
import type { FlowInitOptions } from '../../types';

const defaults: FlowInitOptions = { workflow: 'classic', branches: { production: 'main', develop: 'develop' }, prefixes: { feature: 'feature/', release: 'release/' }, versionTagPrefix: '' };
const setBranches = (...names: string[]) => {
  branchStore.branches = names.map(name => ({
    name, current: false, ahead: 0, behind: 0, hash: 'a', ...(name.startsWith('origin/') ? { remote: 'origin' } : {}),
  }));
};

beforeEach(() => setBranches('main'));

describe('flowInitNamesError', () => {
  it('accepts the defaults, existing branch names included', () => {
    expect(flowInitNamesError(defaults)).toBeNull();
    // git-flow reuses existing branches, so a name that is taken is fine.
    setBranches('main', 'develop');
    expect(flowInitNamesError(defaults)).toBeNull();
  });

  it('rejects a branch name or prefix git would refuse', () => {
    expect(flowInitNamesError({ ...defaults, branches: { production: 'main', develop: 'dev elop' } })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, prefixes: { feature: 'feat..' } })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, versionTagPrefix: '-v' })).not.toBeNull();
  });

  it('rejects one branch in two roles, and a source branch that does not exist', () => {
    expect(flowInitNamesError({ ...defaults, branches: { production: 'main', develop: 'main' } })).toContain('different name');
    setBranches('origin/main');
    expect(flowInitNamesError(defaults)).toContain("'main' does not exist");
  });
});

describe('flowInitStartPoint', () => {
  it('says what a missing branch is created from: the remote one, else the source', () => {
    const gitlab: FlowInitOptions = { ...defaults, workflow: 'gitlab', branches: { production: 'live', staging: 'pre', main: 'main' } };
    setBranches('main', 'origin/main', 'origin/pre');
    expect((['production', 'staging', 'main'] as const).map(role => flowInitStartPoint({ ...gitlab, remote: 'origin' }, role))).toEqual(['main', 'origin/pre', null]);
    setBranches('main', 'live', 'pre');
    expect((['production', 'staging', 'main'] as const).map(role => flowInitStartPoint(gitlab, role))).toEqual([null, null, null]);
  });
});

describe('flowInitStartPoint with a picked remote', () => {
  it('looks on that remote only', () => {
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'a' },
      { name: 'company/develop', remote: 'company', current: false, ahead: 0, behind: 0, hash: 'a' },
    ];
    expect(flowInitStartPoint({ ...defaults, remote: 'company' }, 'develop')).toBe('company/develop');
    expect(flowInitStartPoint({ ...defaults, remote: 'origin' }, 'develop')).toBe('main');
  });
});

describe('flowInitBranches', () => {
  it("uses master for the repository's own branch only when there is no main", () => {
    setBranches('master');
    expect(flowInitBranches('classic')).toEqual({ production: 'master', develop: 'develop' });
    expect(flowInitBranches('gitlab')).toEqual({ production: 'production', staging: 'staging', main: 'master' });
    setBranches('main', 'master');
    expect(flowInitBranches('classic')).toEqual({ production: 'main', develop: 'develop' });
  });
});
