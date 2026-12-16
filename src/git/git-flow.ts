import { GitError } from './git-error';
import type { BranchInfo, FlowBranches, FlowConfig, FlowType } from './types';
import { logWarning } from '../utils/log';

/** The git access GitFlow needs, provided by GitService. */
export interface FlowGitHost {
  exec(args: string[], options?: { silent?: boolean }): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  branches(): Promise<BranchInfo[]>;
  checkout(ref: string): Promise<void>;
  /** `git pull --rebase` on the checked-out branch. */
  pullRebase(): Promise<void>;
}

/** The branch prefix config key and the branches each flow type starts from
 *  and finishes into. */
const FLOW_TYPES: Record<FlowType, {
  prefix: (c: FlowConfig) => string;
  startBase: (c: FlowConfig) => string[];
  finishInto: (c: FlowConfig) => string[];
  /** Release and hotfix finishes tag; `-m` keeps git from opening an editor for the tag message. */
  tagged: boolean;
}> = {
  feature: { prefix: c => c.featurePrefix, startBase: c => [c.developBranch], finishInto: c => [c.developBranch], tagged: false },
  release: { prefix: c => c.releasePrefix, startBase: c => [c.developBranch], finishInto: c => [c.productionBranch, c.developBranch], tagged: true },
  hotfix: { prefix: c => c.hotfixPrefix, startBase: c => [c.productionBranch], finishInto: c => [c.productionBranch, c.developBranch], tagged: true },
};

/** Whether `value` names a flow type; a webview message carries it as a plain string. */
export function isFlowType(value: string): value is FlowType {
  return Object.hasOwn(FLOW_TYPES, value);
}

/**
 * Git Flow through the `git flow` (git-flow AVH) CLI: init, start/finish of
 * feature, release and hotfix branches, and reading its config. Each step
 * first rebases the involved branches that are behind their upstream, and a
 * start checks that git-flow really created the branch.
 */
export class GitFlow {
  constructor(private readonly git: FlowGitHost) {}

  async isInstalled(): Promise<boolean> {
    try {
      await this.git.exec(['flow', 'version']);
      return true;
    } catch (err) {
      logWarning('flow version check failed', err);
      return false;
    }
  }

  /** Whether git-flow is installed and initialized here, and its config: what the toolbar shows. */
  async status(): Promise<{ installed: boolean; initialized: boolean; config: FlowConfig | null }> {
    const [installed, config] = await Promise.all([this.isInstalled(), this.config()]);
    if (!installed) return { installed, initialized: false, config: null };
    const initialized = await this.isInitialized(config);
    return { installed, initialized, config: initialized ? config : null };
  }

  /** `config` saves reading it again when the caller already has it. */
  async isInitialized(known?: FlowConfig | null): Promise<boolean> {
    try {
      const config = known === undefined ? await this.config() : known;
      if (!config) return false;
      const [productionExists, developExists] = await Promise.all([
        this.localBranchExists(config.productionBranch),
        this.localBranchExists(config.developBranch),
      ]);
      return productionExists && developExists;
    } catch (err) {
      if (err instanceof GitError && err.exitCode === 1) return false;
      logWarning('flow init check failed', err);
      return false;
    }
  }

  async init(options: FlowConfig): Promise<string> {
    if (options.productionBranch === options.developBranch) {
      throw new GitError('Git Flow production and develop branches must be different.', 1, ['flow', 'init']);
    }

    if (!(await this.localBranchExists(options.productionBranch))) {
      throw new GitError(
        `Branch '${options.productionBranch}' does not exist. Create the production branch first or ensure at least one commit exists.`,
        1,
        ['flow', 'init']
      );
    }
    await this.pullRebaseBranchesBehindUpstream([options.productionBranch]);

    await this.clearBranchConfig();
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.branch.master', options.productionBranch]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.branch.develop', options.developBranch]);
    await this.git.exec(['flow', 'init', '-f', '-d']);

    if (!(await this.localBranchExists(options.developBranch))) {
      await this.git.exec(['branch', options.developBranch, options.productionBranch]);
    }
    await this.assertLocalBranchExists(options.developBranch, 'Git Flow initialization');

    await this.writeConfig(options);

    const persisted = await this.config();
    if (!persisted || !configMatches(persisted, options)) {
      throw new GitError('Git Flow initialization did not persist the requested configuration.', 1, ['flow', 'init']);
    }

    return 'Git Flow initialized';
  }

  /** `git flow <type> start <name>`: feature name, or release/hotfix version. */
  async start(type: FlowType, name: string): Promise<string> {
    this.git.assertSafeRef(name, `flow ${type} start`);
    const config = await this.requireConfig();
    const spec = FLOW_TYPES[type];
    await this.pullRebaseBranchesBehindUpstream(spec.startBase(config));
    const result = await this.git.exec(['flow', type, 'start', name]);
    await this.assertLocalBranchExists(`${spec.prefix(config)}${name}`, `Git Flow ${type} start`);
    return result;
  }

  /** `git flow <type> finish <name>`, tagging releases and hotfixes. */
  async finish(type: FlowType, name: string): Promise<string> {
    this.git.assertSafeRef(name, `flow ${type} finish`);
    const config = await this.requireConfig();
    const spec = FLOW_TYPES[type];
    await this.pullRebaseBranchesBehindUpstream([...spec.finishInto(config), `${spec.prefix(config)}${name}`]);
    return this.git.exec(spec.tagged
      ? ['flow', type, 'finish', '-m', name, name]
      : ['flow', type, 'finish', name]);
  }

  /** The repo's git-flow config, or null when it isn't initialized. */
  async config(): Promise<FlowConfig | null> {
    let raw: string;
    try {
      // Every gitflow key in one read; exit 1 means there is none.
      raw = await this.git.exec(['config', '--local', '-z', '--get-regexp', '^gitflow\\.']);
    } catch (err) {
      if (err instanceof GitError && err.exitCode === 1) return null;
      logWarning('failed to get flow config', err);
      return null;
    }
    return parseFlowConfig(raw);
  }

  /** Local feature/release/hotfix branches, by their configured prefixes. */
  async branches(): Promise<FlowBranches> {
    // Read from the refs, not `git branch --list`, whose display text marks a
    // branch checked out in another worktree with `+ ` and lists a detached
    // HEAD as a pseudo-branch. Listed alongside the config read; its failure
    // matters only once a config exists.
    const [config, list] = await Promise.all([
      this.config(),
      this.git.branches().then(
        all => ({ names: all.filter(b => !b.remote).map(b => b.name) }),
        (err: unknown) => ({ err }),
      ),
    ]);
    if (!config) return { features: [], releases: [], hotfixes: [] };
    if ('err' in list) throw list.err;
    const { names } = list;

    return {
      features: names.filter(b => b.startsWith(config.featurePrefix)),
      releases: names.filter(b => b.startsWith(config.releasePrefix)),
      hotfixes: names.filter(b => b.startsWith(config.hotfixPrefix)),
    };
  }

  private async localBranchExists(name: string): Promise<boolean> {
    this.git.assertSafeRef(name, 'branch exists');
    try {
      await this.git.exec(['show-ref', '--verify', '--quiet', `refs/heads/${name}`], { silent: true });
      return true;
    } catch {
      return false;
    }
  }

  private async assertLocalBranchExists(name: string, operation: string): Promise<void> {
    if (await this.localBranchExists(name)) return;
    throw new GitError(`${operation} reported success, but branch '${name}' was not created.`, 1, []);
  }

  /** Rebase each named local branch that is behind its upstream onto it,
   *  then return to the branch (or commit) that was checked out. */
  private async pullRebaseBranchesBehindUpstream(branchNames: string[]): Promise<void> {
    const names = Array.from(new Set(branchNames.filter(Boolean)));
    if (names.length === 0) return;
    const nameSet = new Set(names);
    const branches = await this.git.branches();
    const behindBranches = branches
      .filter(branch => !branch.remote && nameSet.has(branch.name) && !!branch.upstream && !branch.upstreamGone && branch.behind > 0);
    if (behindBranches.length === 0) return;

    const currentBranch = branches.find(branch => branch.current && !branch.remote)?.name;
    const originalRef = currentBranch
      ?? await this.git.exec(['rev-parse', '--verify', 'HEAD'], { silent: true }).then(s => s.trim()).catch(() => undefined);
    let checkedOutBranch = currentBranch;

    for (const branch of behindBranches) {
      if (checkedOutBranch !== branch.name) {
        await this.git.checkout(branch.name);
        checkedOutBranch = branch.name;
      }
      await this.git.pullRebase();
    }

    if (originalRef && checkedOutBranch !== originalRef) {
      await this.git.checkout(originalRef);
    }
  }

  private async requireConfig(): Promise<FlowConfig> {
    const config = await this.config();
    if (!config) {
      throw new GitError('Git Flow is not initialized for this repository.', 1, ['flow']);
    }
    return config;
  }

  private async clearBranchConfig(): Promise<void> {
    await Promise.all([
      this.git.exec(['config', '--local', '--unset-all', 'gitflow.branch.master'], { silent: true }).catch(() => undefined),
      this.git.exec(['config', '--local', '--unset-all', 'gitflow.branch.develop'], { silent: true }).catch(() => undefined),
    ]);
  }

  private async writeConfig(options: FlowConfig): Promise<void> {
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.branch.master', options.productionBranch]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.branch.develop', options.developBranch]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.prefix.feature', options.featurePrefix]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.prefix.release', options.releasePrefix]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.prefix.hotfix', options.hotfixPrefix]);
    await this.git.exec(['config', '--local', '--replace-all', 'gitflow.prefix.versiontag', options.versionTagPrefix]);
  }
}

function configMatches(config: FlowConfig, options: FlowConfig): boolean {
  return config.productionBranch === options.productionBranch
    && config.developBranch === options.developBranch
    && config.featurePrefix === options.featurePrefix
    && config.releasePrefix === options.releasePrefix
    && config.hotfixPrefix === options.hotfixPrefix
    && config.versionTagPrefix === options.versionTagPrefix;
}

/**
 * The git-flow config from `git config -z --get-regexp '^gitflow\.'`
 * (`<key>\n<value>\0` per entry, the last value of a key winning, as
 * `--get` does), or null when a required key is missing.
 */
export function parseFlowConfig(raw: string): FlowConfig | null {
  const values = new Map<string, string>();
  for (const entry of raw.split('\0')) {
    const nl = entry.indexOf('\n');
    if (nl > 0) values.set(entry.slice(0, nl).toLowerCase(), entry.slice(nl + 1).trim());
  }
  const productionBranch = values.get('gitflow.branch.master');
  const developBranch = values.get('gitflow.branch.develop');
  const featurePrefix = values.get('gitflow.prefix.feature');
  const releasePrefix = values.get('gitflow.prefix.release');
  const hotfixPrefix = values.get('gitflow.prefix.hotfix');
  if (productionBranch === undefined || developBranch === undefined || featurePrefix === undefined
    || releasePrefix === undefined || hotfixPrefix === undefined) return null;
  return {
    productionBranch, developBranch, featurePrefix, releasePrefix, hotfixPrefix,
    versionTagPrefix: values.get('gitflow.prefix.versiontag') ?? '',
  };
}
