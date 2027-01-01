// Settings only the plugin has, for what VS Code's own ones do there
// (`git.autofetch`, `git.autofetchPeriod`).
import ownSettings from './own-settings.json' with { type: 'json' };

/** The most settings Orca takes from one plugin. */
const MAX_SETTINGS = 64;

/** Left at their default in Orca, as there is no room for more. */
export const LEFT_OUT = ['showWorktreeChanges', 'showCommitBody', 'showPullRequests', 'dateSource'];

const PREFIX = 'gitGraphPlus.';

/** Descriptions that explain VS Code's own ways. */
const DESCRIPTIONS = {
  locale: 'UI language (auto = follow Orca\'s language).',
  diffEncoding: 'Encoding used to show file content in diffs when it is not valid UTF-8 (e.g. euc-kr for legacy Korean sources). Valid UTF-8 is always shown as UTF-8, and auto expects nothing else.',
  graphColors: 'Custom color palette for graph rails, replacing Graph Color Scheme: a JSON list of hex colors, e.g. ["#e6194b", "#3cb44b", "#4363d8"]. When there are more branches than colors, the palette cycles. Branch Colors rules take precedence over it. Empty uses the scheme.',
  branchColors: 'Assign fixed colors to branches by name pattern in the graph: a JSON list of rules, e.g. [{ "pattern": "^main$", "color": "#e6194b" }]. Patterns are regular expressions and match anywhere in the name unless anchored; the first matching rule wins.',
  commitMessageLinks: 'Turn matching text in commit messages into clickable links: a JSON list of rules, e.g. [{ "pattern": "([A-Z]+-\\\\d+)", "url": "https://my.tracker/browse/$1" }]. $1, $2, ... stand for the pattern\'s capture groups. Rules are applied in order, before built-in auto-detection. Only http and https URLs are opened.',
  showPipelineStatus: 'Show the status of CI pipelines (GitHub Actions, GitLab CI/CD) next to their commit in the graph. While the graph is in view, it asks the remote\'s own host for its recent pipelines with a login this computer already has (gh, glab or the one Git has saved). When off, only the Pipelines view asks.',
  dateLocale: 'Locale used to format dates, as a BCP 47 tag such as en-CA, en-GB or ko-KR. Leave empty to use the default. Invalid tags fall back to the default.',
  renderMarkdownInGraph: 'Render inline Markdown (code, bold, italic, strikethrough and links) in commit subjects in the graph. The Commit Details panel renders the full message as Markdown regardless of this setting.',
  repoLinkRemote: 'Remote whose issues and pull requests the auto-detected links open, e.g. upstream when you work in forks. Empty, or a name the repository has no remote for, uses the one in Git\'s checkout.defaultRemote, else origin, else the first remote.',
  repoLinkHosts: 'Tell auto-detected links which forge a self-hosted host runs, also for opening the remote\'s page: a JSON map from the remote\'s host name to github, gitlab, gitea (also for Forgejo) or bitbucket (Data Center), e.g. { "lab.company.com": "gitlab" }. Links are added while Auto Detect Repo Links is on.',
};

/** What the picker shows for each choice of a list, by its value. */
const CHOICES = {
  locale: { auto: "Auto (Orca's language)", en: 'English', ko: '한국어', 'zh-cn': '简体中文' },
  graphSortOrder: { 'author-date': 'Author date', date: 'Date (committer date)', topological: 'Topological (parents after children)' },
  graphStyle: { rounded: 'Rounded (smooth curves)', angular: 'Angular (right-angled elbows)' },
  graphColorScheme: { default: 'Default (12 colors)', highContrast: 'High contrast (10 strongly distinct colors)', colorblind: 'Colorblind (6 colors told apart in common color blindness)' },
  avatars: { online: 'Online (Gravatar, or GitHub for its noreply emails)', local: 'Local (generated, nothing sent over the network)', off: 'Off (names only)' },
  dateType: { absolute: 'Absolute (date and time)', relative: 'Relative (e.g. 5m ago)' },
  'commitDetails.defaultTab': { commit: 'Commit (message, author, signature)', changes: 'Changes (changed files and diff)' },
  'commitDetails.layout': { tabs: 'Tabs (details and changed files apart)', combined: 'Combined (details and changed files side by side)' },
  'interactiveRebase.mode': { ui: 'UI (built-in editor)', classic: 'Classic (git rebase -i in a terminal)' },
  autoFetch: { true: 'On (the current branch\'s remote)', all: 'On (all remotes)', false: 'Off' },
  'defaults.push.force': { none: 'None', 'with-lease': 'With lease (--force-with-lease)', force: 'Force (--force)' },
  'defaults.merge.mode': { default: 'Default (fast-forward when possible)', 'no-ff': 'No-ff (always create a merge commit)', squash: 'Squash' },
  'defaults.dragMerge.mode': { default: 'Default (fast-forward when possible)', 'no-ff': 'No-ff (always create a merge commit)', squash: 'Squash' },
  'defaults.checkout.dirty': { keep: 'Keep local changes', stash: 'Stash local changes', discard: 'Discard local changes' },
  'defaults.reset.mode': { soft: 'Soft (keep changes staged)', mixed: 'Mixed (keep changes unstaged)', hard: 'Hard (discard all changes)' },
};

/** @param {string} key @param {string[]} values */
const choiceLabels = (key, values) => values.map(value => {
  const label = /** @type {Record<string, Record<string, string>>} */ (CHOICES)[key]?.[value];
  if (!label) throw new Error(`The choice ${key}: ${value} has no name in CHOICES`);
  return label;
});

const words = name => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, first => first.toUpperCase());

/** As VS Code's settings page names it: `defaults.push.force` is `Defaults › Push: Force`. */
function settingTitle(key) {
  const parts = key.split('.').map(words);
  const label = parts.pop();
  return parts.length ? `${parts.join(' › ')}: ${label}` : label;
}

/** VS Code's Markdown as plain text; `#gitGraphPlus.x#` is a link to a setting. */
const plain = markdown => markdown
  .replace(/`#gitGraphPlus\.([\w.]+)#`/g, (_, key) => settingTitle(key))
  .replace(/\*\*|`/g, '');

/**
 * The extension's settings, and the plugin's own, as `contributes.settings`. Orca doesn't translate
 * them, so they are in English.
 * @param {{ contributes: { configuration: Array<{ properties: Record<string, any> }> } }} pkg
 * @param {Record<string, string>} nls package.nls.json
 * @returns {Array<{ key: string; title: string; description: string; type: string; default: string | number | boolean; enum?: string[]; enumLabels?: string[]; minimum?: number; maximum?: number; multiline?: true }>}
 */
export function createSettings(pkg, nls) {
  const settings = pkg.contributes.configuration.flatMap(group => (
    Object.entries(group.properties).sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
  )).filter(([name]) => !LEFT_OUT.includes(name.slice(PREFIX.length))).map(([name, schema]) => {
    const key = name.slice(PREFIX.length);
    const isJson = schema.type === 'array' || schema.type === 'object';
    const text = (/** @type {string} */ id) => plain(nls[id.slice(1, -1)]);
    return {
      key,
      title: settingTitle(key),
      description: (DESCRIPTIONS[key] ?? text(schema.markdownDescription ?? schema.description)).replace(/[^.]$/, '$&.'),
      // Orca has no list or map: worker/settings.ts reads them from JSON text.
      ...(isJson ? { type: 'string', default: '', multiline: true } : { type: schema.type, default: schema.default }),
      ...(schema.enum && { enum: schema.enum, enumLabels: choiceLabels(key, schema.enum) }),
      ...(schema.minimum !== undefined && { minimum: schema.minimum }),
      ...(schema.maximum !== undefined && { maximum: schema.maximum }),
    };
  });
  const own = ownSettings.map(setting => ({
    ...setting, title: settingTitle(setting.key), ...(setting.enum && { enumLabels: choiceLabels(setting.key, setting.enum) }),
  }));
  // Next to the setting about refreshing.
  settings.splice(settings.findIndex(({ key }) => key === 'autoRefresh') + 1, 0, ...own);
  if (settings.length > MAX_SETTINGS) throw new Error(`${settings.length} settings, but Orca takes at most ${MAX_SETTINGS}`);
  return settings;
}
