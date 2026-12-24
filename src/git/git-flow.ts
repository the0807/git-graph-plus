import { GitError } from './git-error';
import type { BranchInfo, FlowBranches, FlowBase, FlowCli, FlowConfig, FlowInitOptions, FlowStatus, FlowTopic } from './types';
import { logWarning } from '../utils/log';
import { headRef, remoteBranchRef } from './ref-names';
import { mainRemote } from './upstream-ref';
import { FLOW_WORKFLOWS, isFlowWorkflow } from './flow-workflows';

/** The git access GitFlow needs, provided by GitService. */
export interface FlowGitHost {
  exec(args: string[]): Promise<string>;
  assertSafeRef(ref: string, context: string): void;
  branches(): Promise<BranchInfo[]>;
  getRemoteNames(): Promise<string[]>;
}

/** The key that names git-flow's remote: `gitflow.origin`, or its other name where only that is set. */
const remoteKey = (values: Map<string, string>) =>
  !values.get('gitflow.origin') && values.get('gitflow.remote') ? 'gitflow.remote' : 'gitflow.origin';

const configuredRemote = (values: Map<string, string>) => values.get(remoteKey(values)) || undefined;

/**
 * Git Flow through the `git flow` CLI of git-flow-next (https://git-flow.sh):
 * init, start/finish of feature, release, hotfix, ... branches, and reading the
 * workflow from its config: Git Flow, GitHub Flow, GitLab Flow or one of the
 * repository's own. A repository set up by the older git-flow (AVH) keeps
 * working: its config is read here as git-flow-next itself reads it. A start
 * checks that git-flow really created the branch.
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

  /** Which git-flow is installed, whether the repository is set up for one
   *  (a clone can be while git-flow-next is missing), and its config. */
  async status(): Promise<FlowStatus> {
    const [cli, values] = await Promise.all([this.cli(), this.configValues()]);
    const config = flowConfigOf(values);
    const initialized = await this.isInitialized(config);
    const remote = configuredRemote(values);
    return { cli, initialized, config: initialized ? config : null, ...(remote && { remote }) };
  }

  /** `config` saves reading it again when the caller already has it. */
  async isInitialized(known?: FlowConfig | null): Promise<boolean> {
    try {
      const config = known === undefined ? await this.config() : known;
      if (!config) return false;
      const exist = await Promise.all(config.bases.map(base => this.localBranchExists(base.name)));
      return exist.every(Boolean);
    } catch (err) {
      // config() and the branch checks read their own failures as "not set";
      // what lands here is a configured branch name that can't be a ref.
      logWarning('flow init check failed', err);
      return false;
    }
  }

  async init(options: FlowInitOptions): Promise<string> {
    const fail = (message: string) => new GitError(message, 1, ['flow', 'init']);
    if (!isFlowWorkflow(options.workflow)) throw fail(`Unknown workflow: ${String(options.workflow)}`);
    const workflow = FLOW_WORKFLOWS[options.workflow];
    const branches = workflow.branches.map(({ role, name }) => ({ role, preset: name, name: options.branches[role] ?? '' }));
    const names = branches.map(b => b.name);
    for (const name of names) this.git.assertSafeRef(name, 'flow init');
    if (new Set(names).size < names.length) throw fail(`The ${workflow.title} branches must be different.`);

    const source = branches.find(b => b.role === workflow.source)!.name;
    if (!(await this.localBranchExists(source))) {
      throw fail(`Branch '${source}' does not exist. Create it first or ensure at least one commit exists.`);
    }

    const before = await this.configValues();
    if (before.has('gitflow.version') && !flowConfigOf(before)) {
      throw fail('This repository already has a git-flow setup that Git Graph+ cannot read. Initializing would overwrite it.');
    }

    const remoteNames = await this.git.getRemoteNames();
    if (options.remote !== undefined && !remoteNames.includes(options.remote)) {
      throw fail(`Remote '${options.remote}' does not exist.`);
    }
    // git-flow fetches from and pushes to `origin` unless told another name.
    const usedRemote = configuredRemote(before) ?? 'origin';
    const remote = options.remote
      ?? (remoteNames.includes(usedRemote) ? usedRemote : mainRemote(remoteNames) ?? usedRemote);

    // Created here: git-flow would start a missing branch from its parent even
    // when the remote has one.
    for (const name of names) {
      if (await this.localBranchExists(name)) continue;
      await this.git.exec(['branch', name, await this.refExists(remoteBranchRef(remote, name)) ? `${remote}/${name}` : source]);
    }

    // A re-init would keep what an earlier workflow had and this one doesn't.
    await this.removeBranchSections(branchSections(before));
    await this.git.exec(['flow', 'init', '-f', `--preset=${options.workflow}`, '--no-create-branches']);
    if (remote !== usedRemote) await this.setConfig(remoteKey(before), remote);
    await this.renameBases(new Map(branches.filter(b => b.name !== b.preset).map(b => [b.preset, b.name])));
    for (const type of workflow.types) {
      await this.setConfig(`gitflow.branch.${type}.prefix`, options.prefixes[type] ?? '');
      if (workflow.tags && (type === 'release' || type === 'hotfix')) {
        await this.setConfig(`gitflow.branch.${type}.tagprefix`, options.versionTagPrefix);
      }
    }

    const saved = await this.config();
    const asAsked = saved && names.every(name => saved.bases.some(base => base.name === name))
      && workflow.types.every(type => saved.topics[type]?.prefix === (options.prefixes[type] ?? ''));
    if (!asAsked) throw fail('Git Flow initialization did not persist the requested configuration.');
    return 'Git Flow initialized';
  }

  private async setConfig(key: string, value: string): Promise<void> {
    await this.git.exec(['config', '--local', '--replace-all', key, value]);
  }

  private async removeBranchSections(names: string[]): Promise<void> {
    for (const name of names) {
      await this.git.exec(['config', '--local', '--remove-section', `gitflow.branch.${name}`]).catch((err: unknown) => {
        // Set in the user's global config instead: not ours to remove.
        logWarning('removing a flow branch setting failed', err);
      });
    }
  }

  /** Give the branches a preset set up other names (old -> new). init's own
   *  name options can't: they know only main and develop. */
  private async renameBases(renames: Map<string, string>): Promise<void> {
    if (!renames.size) return;
    const values = await this.configValues();
    // All removed before any is written: a new name can be another's old one.
    await this.removeBranchSections([...renames.keys()]);
    for (const [key, value] of values) {
      const [, section, name] = BRANCH_KEY.exec(key) ?? [];
      if (!section) continue;
      const isRef = name === 'parent' || name === 'startpoint';
      const newValue = isRef ? renames.get(value) ?? value : value;
      const newSection = renames.get(section) ?? section;
      if (newSection !== section || newValue !== value) {
        await this.setConfig(`gitflow.branch.${newSection}.${name}`, newValue);
      }
    }
  }

  /** `git flow <type> start <name>`: feature name, or release/hotfix version. */
  async start(type: string, name: string): Promise<string> {
    this.git.assertSafeRef(name, `flow ${type} start`);
    const { prefix } = topicOf(await this.config(), type);
    const result = await this.git.exec(['flow', type, 'start', name]);
    await this.assertLocalBranchExists(`${prefix}${name}`, `Git Flow ${type} start`);
    return result;
  }

  /** `git flow <type> finish <name>`, with a tag message if it tags. What the
   *  config says about fetching and merging goes before the defaults here. */
  async finish(type: string, name: string): Promise<string> {
    this.git.assertSafeRef(name, `flow ${type} finish`);
    const values = await this.configValues();
    const topic = topicOf(flowConfigOf(values), type);
    // git-flow would merge it into its parent and delete it all the same.
    if (!topic.finishes) throw new GitError(`A ${type} branch is meant to stay and is not finished.`, 1, ['flow', type, 'finish']);
    const args = ['flow', type, 'finish'];
    const isSet = (...keys: string[]) => keys.some(key => values.has(`gitflow.${type}.finish.${key}`));
    // git-flow-next fetches first, and stops when that fails. Fetching is the
    // panel's own action, the one that can ask for credentials.
    if (!isSet('fetch')) args.push('--no-fetch');
    // It also fast-forwards, which would leave no trace of the branch.
    const merges = (values.get(`gitflow.branch.${type}.upstreamstrategy`) ?? 'merge') === 'merge';
    if (merges && !isSet('no-ff', 'ff', 'ff-only', 'rebase', 'squash')) args.push('--no-ff');
    if (topic.tagPrefix !== null) args.push('-m', name);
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

  /** The local branches of each type, by their configured prefixes. */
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
    if (!config) return {};
    if ('err' in list) throw list.err;
    const { names } = list;
    // An empty prefix would claim every branch, main and develop included:
    // such a type lists none rather than the whole repo.
    const under = (prefix: string) => (prefix
      ? names.filter(b => b.startsWith(prefix) && !config.bases.some(base => base.name === b))
      : []);
    return Object.fromEntries(Object.entries(config.topics).map(([type, topic]) => [type, under(topic?.prefix ?? '')]));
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
}

/** How the repository handles `type`, refusing one it isn't set up for rather
 *  than leaving git-flow to answer with a usage error. */
function topicOf(config: FlowConfig | null, type: string): FlowTopic {
  if (!config) throw new GitError('Git Flow is not initialized for this repository.', 1, ['flow', type]);
  const topic = Object.hasOwn(config.topics, type) ? config.topics[type] : undefined;
  if (!topic) throw new GitError(`This repository's workflow has no ${type} branches.`, 1, ['flow', type]);
  return topic;
}

/** A git-flow-next setting of one branch or branch type: its name, and the
 *  setting's. A branch name may hold dots. */
const BRANCH_KEY = /^gitflow\.branch\.(.+)\.([^.]+)$/;

function branchSections(values: Map<string, string>): string[] {
  const names = [...values.keys()].map(key => BRANCH_KEY.exec(key)?.[1]);
  return [...new Set(names.filter(name => name !== undefined))];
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

/**
 * The workflow in the gitflow keys: git-flow-next's own, else the one git-flow
 * AVH wrote, which git-flow-next goes by until it is initialized itself. Null
 * when there is none, or it lacks branches or branch types.
 */
export function flowConfigOf(values: Map<string, string>): FlowConfig | null {
  const config = values.has('gitflow.version') ? nextConfig(values) : avhConfig(values);
  return config?.bases.length && Object.keys(config.topics).length ? config : null;
}

function nextConfig(values: Map<string, string>): FlowConfig {
  const bases: FlowBase[] = [];
  const topics: FlowConfig['topics'] = {};
  for (const name of branchSections(values)) {
    const get = (key: string) => values.get(`gitflow.branch.${name}.${key}`);
    const parent = get('parent');
    if (get('type') === 'base') {
      bases.push({ name, parent: parent || null, autoUpdate: get('autoupdate') === 'true' });
    } else if (get('type') === 'topic' && parent) {
      topics[name] = {
        prefix: get('prefix') ?? '',
        startPoint: get('startpoint') || parent,
        parent,
        tagPrefix: get('tag') === 'true' ? get('tagprefix') ?? '' : null,
        finishes: get('upstreamstrategy') !== 'none',
      };
    }
  }
  return { bases, topics };
}

/** Git Flow as AVH knows it: its settings name only the branches and prefixes. */
function avhConfig(values: Map<string, string>): FlowConfig | null {
  const production = values.get('gitflow.branch.master');
  const develop = values.get('gitflow.branch.develop');
  const feature = values.get('gitflow.prefix.feature');
  const release = values.get('gitflow.prefix.release');
  const hotfix = values.get('gitflow.prefix.hotfix');
  if (!production || !develop || feature === undefined || release === undefined || hotfix === undefined) return null;
  const tagPrefix = values.get('gitflow.prefix.versiontag') ?? '';
  const bugfix = values.get('gitflow.prefix.bugfix');
  const support = values.get('gitflow.prefix.support');
  return {
    bases: [
      { name: production, parent: null, autoUpdate: false },
      { name: develop, parent: production, autoUpdate: true },
    ],
    topics: {
      feature: { prefix: feature, startPoint: develop, parent: develop, tagPrefix: null, finishes: true },
      release: { prefix: release, startPoint: develop, parent: production, tagPrefix, finishes: true },
      hotfix: { prefix: hotfix, startPoint: production, parent: production, tagPrefix, finishes: true },
      ...(bugfix && { bugfix: { prefix: bugfix, startPoint: develop, parent: develop, tagPrefix: null, finishes: true } }),
      ...(support && { support: { prefix: support, startPoint: production, parent: production, tagPrefix: null, finishes: false } }),
    },
  };
}
