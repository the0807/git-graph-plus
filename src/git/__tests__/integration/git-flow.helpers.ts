import type { FlowConfig, FlowInitOptions } from '../../types';
import { runGit } from './helpers';

export const CLASSIC: FlowInitOptions = {
  workflow: 'classic',
  branches: { production: 'main', develop: 'develop' },
  prefixes: { feature: 'feature/', bugfix: 'bugfix/', release: 'release/', hotfix: 'hotfix/', support: 'support/' },
  versionTagPrefix: 'v',
};

/** What flowStatus reports for a classic setup with these names. */
export const classicConfig = (production: string, develop: string, [feature, release, hotfix, bugfix = 'bugfix/', support = 'support/']: string[], tagPrefix: string): FlowConfig => ({
  bases: [
    { name: production, parent: null, autoUpdate: false },
    { name: develop, parent: production, autoUpdate: true },
  ],
  topics: {
    feature: { prefix: feature, startPoint: develop, parent: develop, tagPrefix: null, finishes: true },
    release: { prefix: release, startPoint: develop, parent: production, tagPrefix, finishes: true },
    hotfix: { prefix: hotfix, startPoint: production, parent: production, tagPrefix, finishes: true },
    bugfix: { prefix: bugfix, startPoint: develop, parent: develop, tagPrefix: null, finishes: true },
    support: { prefix: support, startPoint: production, parent: production, tagPrefix: null, finishes: false },
  },
});

export const localBranches = (path: string) =>
  runGit(path, ['for-each-ref', '--format=%(refname:short)', 'refs/heads']).trim().split('\n').sort();

/** Branches in a fixed order: git config lists them as they were written. */
export const sorted = (config: FlowConfig | null) =>
  config && { ...config, bases: [...config.bases].sort((a, b) => a.name.localeCompare(b.name)) };
