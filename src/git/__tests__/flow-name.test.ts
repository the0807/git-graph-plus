import { describe, it, expect } from 'vitest';
import { flowPrefix, flowShortName } from '../flow-name';
import type { FlowConfig } from '../types';

const config: FlowConfig = {
  productionBranch: 'main', developBranch: 'develop',
  featurePrefix: 'feature/', releasePrefix: 'release/', hotfixPrefix: 'hotfix/', versionTagPrefix: 'v',
};

describe('flowShortName', () => {
  it('drops the leading prefix of the flow type', () => {
    expect(flowShortName('feature/login', config, 'feature')).toBe('login');
    expect(flowShortName('release/1.2', config, 'release')).toBe('1.2');
  });

  it('leaves the same text further in alone', () => {
    expect(flowShortName('feature/x-feature/y', config, 'feature')).toBe('x-feature/y');
    expect(flowShortName('my-hotfix/1', config, 'hotfix')).toBe('my-hotfix/1');
  });

  it('keeps a branch without the prefix, or with an empty prefix, whole', () => {
    expect(flowShortName('login', config, 'feature')).toBe('login');
    expect(flowShortName('x', { ...config, featurePrefix: '' }, 'feature')).toBe('x');
  });
});

describe('flowPrefix', () => {
  it('reads each type\'s prefix', () => {
    expect(['feature', 'release', 'hotfix'].map(t => flowPrefix(config, t as 'feature'))).toEqual(['feature/', 'release/', 'hotfix/']);
  });
});
