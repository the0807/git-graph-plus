import { GitError } from './git-error';
import type { BranchInfo, FlowBranches, FlowCli, FlowConfig, FlowStatus, FlowType } from './types';
import { logWarning } from '../utils/log';
import { headRef } from './ref-names';
import { flowPrefix } from './flow-name';

/** The git access GitFlow needs, provided by GitService. */
export interface FlowGitHost {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  branches(): Promise<BranchInfo[]>;
}

/** The branch prefix of each flow type, and whether its finish tags. */
const FLOW_TYPES: Record<FlowType, {
  prefix: (c: FlowConfig) => string;
  /** Release and hotfix finishes tag; `-m` keeps git from opening an editor for the tag message. */
  tagged: boolean;
}> = {
  feature: { prefix: c => flowPrefix(c, 'feature'), tagged: false },
  release: { prefix: c => flowPrefix(c, 'release'), tagged: true },
  hotfix: { prefix: c => flowPrefix(c, 'hotfix'), tagged: true },
};

/** Whether `value` names a flow type; a webview message carries it as a plain string. */
export function isFlowType(value: string): value is FlowType {
  return Object.hasOwn(FLOW_TYPES, value);
}

/**
 * Git Flow through the `git flow` CLI of git-flow-next (https://git-flow.sh):
 * init, start/finish of feature, release and hotfix branches, and reading its
 * config. A repository set up by the older git-flow (AVH) keeps working: its
 * config is read here as git-flow-next itself reads it. A start checks that
 * git-flow really created the branch.
 */
export class GitFlow {
  constructor(private readonly git: FlowGitHost) {}

  /** git-flow-next was found once: it stays installed, so the toolbar's status
   *  checks skip spawning `git flow version` again. A miss is not kept, so
   *  installing it mid-session is noticed. */
  private found = false;

  /** Which `git flow` there is. The older editions answer to the same command
   *  but take other options, so they don't count. */
  async cli(): Promise<FlowCli> {
    if (this.found) return 'next';
    try {
      const version = await this.git.exec(['flow', 'version']);
      if (!version.includes('git-flow-next')) return 'other';
      this.found = true;
      return 'next';
    } catch (err) {
      logWarning('flow version check failed', err);
      return 'missing';
    }
  }

  /** Whether git-flow-next is installed and initialized here, and its config. */
  async status(): Promise<FlowStatus> {
    const [cli, config] = await Promise.all([this.cli(), this.config()]);
    if (cli !== 'next') return { cli, initialized: false, config: null };
    const initialized = await this.isInitialized(config);
    return { cli, initialized, config: initialized ? config : null };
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
      // config() and the branch checks read their own failures as "not set";
      // what lands here is a configured branch name that can't be a ref.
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

    const values = await this.configValues();
    if (values.has('gitflow.version') && !flowConfigOf(values)) {
      throw new GitError(
        'This repository already has a git-flow-next setup other than classic Git Flow. Initializing would overwrite it.',
        1,
        ['flow', 'init']
      );
    }

    // git-flow would start a missing develop from production even when the
    // remote has one.
    if (!(await this.localBranchExists(options.developBranch))) {
      const remote = `origin/${options.developBranch}`;
      const start = await this.refExists(`refs/remotes/${remote}`) ? remote : options.productionBranch;
      await this.git.exec(['branch', options.developBranch, start]);
    }

    // A re-init keeps the base branches it had before under their old names.
    for (const name of baseBranches(values)) {
      if (name === options.productionBranch || name === options.developBranch) continue;
      await this.git.exec(['config', '--local', '--remove-section', `gitflow.branch.${name}`]).catch((err: unknown) => {
        // Set in the user's global config instead: not ours to remove.
        logWarning('removing an old flow branch failed', err);
      });
    }
    await this.git.exec([
      'flow', 'init', '-f', `--main=${options.productionBranch}`, `--develop=${options.developBranch}`,
    ]);

    // Not as options of init, which ignores an empty one.
    const prefixes: [string, string][] = [
      ['feature.prefix', options.featurePrefix],
      ['release.prefix', options.releasePrefix],
      ['hotfix.prefix', options.hotfixPrefix],
      ['release.tagprefix', options.versionTagPrefix],
      ['hotfix.tagprefix', options.versionTagPrefix],
    ];
    for (const [key, value] of prefixes) {
      await this.git.exec(['config', '--local', '--replace-all', `gitflow.branch.${key}`, value]);
    }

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
    const result = await this.git.exec(['flow', type, 'start', name]);
    await this.assertLocalBranchExists(`${spec.prefix(config)}${name}`, `Git Flow ${type} start`);
    return result;
  }

  /** `git flow <type> finish <name>`, tagging releases and hotfixes. What the
   *  config says about fetching and merging goes before the defaults here. */
  async finish(type: FlowType, name: string): Promise<string> {
    this.git.assertSafeRef(name, `flow ${type} finish`);
    const values = await this.configValues();
    if (!flowConfigOf(values)) throw notInitialized();
    const args = ['flow', type, 'finish'];
    const isSet = (...keys: string[]) => keys.some(key => values.has(`gitflow.${type}.finish.${key}`));
    // git-flow-next fetches first, and stops when that fails. Fetching is the
    // panel's own action, the one that can ask for credentials.
    if (!isSet('fetch')) args.push('--no-fetch');
    // It also fast-forwards, which would leave no trace of the branch.
    const merges = (values.get(`gitflow.branch.${type}.upstreamstrategy`) ?? 'merge') === 'merge';
    if (merges && !isSet('no-ff', 'ff', 'ff-only', 'rebase', 'squash')) args.push('--no-ff');
    if (FLOW_TYPES[type].tagged) args.push('-m', name);
    return this.git.exec([...args, name]);
  }

  /** The repo's git-flow config, or null when it isn't initialized. */
  async config(): Promise<FlowConfig | null> {
    return flowConfigOf(await this.configValues());
  }

  /** Every gitflow key in one read, from all config files, as git-flow does. */
  private async configValues(): Promise<Map<string, string>> {
    try {
      return parseConfigValues(await this.git.exec(['config', '-z', '--get-regexp', '^gitflow\\.']));
    } catch (err) {
      // Exit 1 means there is none.
      if (!(err instanceof GitError && err.exitCode === 1)) logWarning('failed to get flow config', err);
      return new Map();
    }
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
    // An empty prefix would claim every branch, main and develop included:
    // such a type lists none rather than the whole repo.
    const under = (prefix: string) => (prefix
      ? names.filter(b => b.startsWith(prefix) && b !== config.productionBranch && b !== config.developBranch)
      : []);

    return {
      features: under(config.featurePrefix),
      releases: under(config.releasePrefix),
      hotfixes: under(config.hotfixPrefix),
    };
  }

  private async localBranchExists(name: string): Promise<boolean> {
    this.git.assertSafeRef(name, 'branch exists');
    return this.refExists(headRef(name));
  }

  private async refExists(ref: string): Promise<boolean> {
    try {
      await this.git.exec(['show-ref', '--verify', '--quiet', ref]);
      return true;
    } catch {
      return false;
    }
  }

  private async assertLocalBranchExists(name: string, operation: string): Promise<void> {
    if (await this.localBranchExists(name)) return;
    throw new GitError(`${operation} reported success, but branch '${name}' was not created.`, 1, []);
  }

  private async requireConfig(): Promise<FlowConfig> {
    const config = await this.config();
    if (!config) throw notInitialized();
    return config;
  }
}

function notInitialized(): GitError {
  return new GitError('Git Flow is not initialized for this repository.', 1, ['flow']);
}

function configMatches(config: FlowConfig, options: FlowConfig): boolean {
  return config.productionBranch === options.productionBranch
    && config.developBranch === options.developBranch
    && config.featurePrefix === options.featurePrefix
    && config.releasePrefix === options.releasePrefix
    && config.hotfixPrefix === options.hotfixPrefix
    && config.versionTagPrefix === options.versionTagPrefix;
}

/** `git config -z --get-regexp` output (`<key>\n<value>\0` per entry). The last
 *  value of a key wins, as `--get` does. git prints the parts of a key that
 *  ignore case in lowercase, and a branch name in one as it is. */
export function parseConfigValues(raw: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const entry of raw.split('\0')) {
    const nl = entry.indexOf('\n');
    if (nl > 0) values.set(entry.slice(0, nl), entry.slice(nl + 1).trim());
  }
  return values;
}

/** The long-lived branches of a git-flow-next config. */
function baseBranches(values: Map<string, string>): string[] {
  const names: string[] = [];
  for (const [key, value] of values) {
    const name = /^gitflow\.branch\.(.+)\.type$/.exec(key)?.[1];
    if (name && value === 'base') names.push(name);
  }
  return names;
}

/**
 * The classic Git Flow setup in the gitflow keys: git-flow-next's own, else
 * the one git-flow AVH wrote, which git-flow-next goes by until it is
 * initialized itself. Null when there is none, or it is another workflow.
 */
export function flowConfigOf(values: Map<string, string>): FlowConfig | null {
  const own = values.has('gitflow.version');
  const prefix = (type: FlowType) =>
    values.get(own ? `gitflow.branch.${type}.prefix` : `gitflow.prefix.${type}`);
  const bases = baseBranches(values);
  const parentOf = (name: string) => values.get(`gitflow.branch.${name}.parent`);
  const productionBranch = own ? bases.find(b => !parentOf(b)) : values.get('gitflow.branch.master');
  const developBranch = own
    ? bases.find(b => parentOf(b) === productionBranch)
    : values.get('gitflow.branch.develop');
  const featurePrefix = prefix('feature');
  const releasePrefix = prefix('release');
  const hotfixPrefix = prefix('hotfix');
  if (!productionBranch || !developBranch || featurePrefix === undefined
    || releasePrefix === undefined || hotfixPrefix === undefined) return null;
  return {
    productionBranch, developBranch, featurePrefix, releasePrefix, hotfixPrefix,
    versionTagPrefix: values.get(own ? 'gitflow.branch.release.tagprefix' : 'gitflow.prefix.versiontag') ?? '',
  };
}
