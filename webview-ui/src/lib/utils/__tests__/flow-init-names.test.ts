import { describe, it, expect } from 'vitest';
import { flowInitNamesError } from '../flow-init-names';

import { branchStore } from '../../stores/branches.svelte';

const defaults = { branches: { production: 'main', develop: 'develop' }, prefixes: { feature: 'feature/', release: 'release/' }, versionTagPrefix: '' };

describe('flowInitNamesError', () => {
  it('accepts the defaults, existing branch names included', () => {
    // git-flow reuses existing branches, so a name that is taken is fine.
    branchStore.branches = [
      { name: 'main', current: true, ahead: 0, behind: 0, hash: 'a' },
      { name: 'develop', current: false, ahead: 0, behind: 0, hash: 'b' },
    ];
    expect(flowInitNamesError(defaults)).toBeNull();
  });

  it('rejects a branch name or prefix git would refuse', () => {
    expect(flowInitNamesError({ ...defaults, branches: { production: 'main', develop: 'dev elop' } })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, prefixes: { feature: 'feat..' } })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, versionTagPrefix: '-v' })).not.toBeNull();
  });
});
