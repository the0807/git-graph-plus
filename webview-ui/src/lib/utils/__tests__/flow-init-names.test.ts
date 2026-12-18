import { describe, it, expect } from 'vitest';
import { flowInitNamesError } from '../flow-init-names';

const defaults = { productionBranch: 'main', developBranch: 'develop', featurePrefix: 'feature/', releasePrefix: 'release/', hotfixPrefix: 'hotfix/', versionTagPrefix: '' };

describe('flowInitNamesError', () => {
  it('accepts the defaults, existing branch names included', () => {
    expect(flowInitNamesError(defaults)).toBeNull();
  });

  it('rejects a branch name or prefix git would refuse', () => {
    expect(flowInitNamesError({ ...defaults, developBranch: 'dev elop' })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, featurePrefix: 'feat..' })).not.toBeNull();
    expect(flowInitNamesError({ ...defaults, versionTagPrefix: '-v' })).not.toBeNull();
  });
});
