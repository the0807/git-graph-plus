// The sidebar panel's buttons and menus, from the ones package.json gives the
// VS Code sidebar, so the two can't drift apart.

const VIEW = 'gitGraphPlus.';

/**
 * @typedef {'branches' | 'remotes' | 'tags' | 'stashes' | 'worktrees'} View
 * @typedef {{ command: string; icon: string; views: View[]; hasUpstream?: boolean }} TitleButton
 * @typedef {{ command: string; icon?: string; view: View; contexts: string[]; group: string; inline: boolean }} ItemAction
 * @typedef {{ labels: Record<'en' | 'ko' | 'zh', Record<string, string>>; title: TitleButton[]; item: ItemAction[] }} SidebarMenus
 * @typedef {{ command: string; when: string; group: string }} MenuEntry
 */

/** @returns {{ get(name: string): string | undefined }} */
const values = entries => ({ get: name => entries[name] });

/**
 * Whether a `when` clause holds, for the operators our menus use: `||`, `&&`,
 * parentheses around alternatives, `==`, `!=` and `=~`.
 * @param {string} when
 * @param {{ get(name: string): string | undefined }} context
 * @returns {boolean}
 */
export function evaluateWhen(when, context) {
  const tokens = when.match(/\|\||&&|==|!=|=~|\(|\)|\/(?:[^/\\]|\\.)+\/|[\w.-]+/g) ?? [];
  if (tokens.join('') !== when.replaceAll(' ', '')) throw new Error(`Can't read the when clause: ${when}`);
  let at = 0;
  const fail = () => { throw new Error(`Can't read the when clause: ${when}`); };
  const word = () => (/^[\w.-]+$/.test(tokens[at] ?? '') ? tokens[at++] : fail());
  const comparison = () => {
    if (tokens[at] === '(') {
      at++;
      const inner = either();
      if (tokens[at++] !== ')') fail();
      return inner;
    }
    const value = context.get(word());
    const operator = tokens[at++];
    if (operator === '=~') {
      const pattern = tokens[at++] ?? '';
      return pattern.startsWith('/') ? new RegExp(pattern.slice(1, -1)).test(value ?? '') : fail();
    }
    if (operator !== '==' && operator !== '!=') fail();
    return (value === word()) === (operator === '==');
  };
  const both = () => {
    let result = comparison();
    while (tokens[at] === '&&') { at++; result = comparison() && result; }
    return result;
  };
  const either = () => {
    let result = both();
    while (tokens[at] === '||') { at++; result = both() || result; }
    return result;
  };
  const result = either();
  return at === tokens.length ? result : fail();
}

/** Every kind of row the shared views make (their `contextValue`). */
const CONTEXTS = [
  'branch', 'branch-current', 'branch-worktree', 'branch-mr', 'branch-current-mr', 'branch-worktree-mr', 'branch-main-worktree', 'branch-main-worktree-mr', 'branch-folder', 'remote', 'remote-branch', 'remote-branch-mr', 'remote-branch-folder',
  'tag', 'stash', 'worktree', 'worktree-main',
];

/** `2_danger@1` sorts by its name, then its number. */
function byGroup(a, b) {
  const [groupA, orderA = '0'] = a.group.split('@');
  const [groupB, orderB = '0'] = b.group.split('@');
  return groupA === groupB ? Number(orderA) - Number(orderB) : groupA < groupB ? -1 : 1;
}

/**
 * @param {{ contributes: {
 *   commands: { command: string; title: string; icon?: string }[];
 *   views: Record<string, { id: string; name: string }[]>;
 *   menus: Record<string, { command?: string; when?: string; group?: string }[]>;
 * } }} pkg
 * @param {Record<'en' | 'ko' | 'zh', Record<string, string>>} nls
 * @returns {SidebarMenus}
 */
export function sidebarMenus(pkg, nls) {
  const { commands, views, menus } = pkg.contributes;
  const icons = new Map(commands.map(c => [c.command, /^\$\((.+)\)$/.exec(c.icon ?? '')?.[1]]));
  const names = Object.values(views).flat().filter(v => v.id.startsWith(VIEW));
  const viewIds = names.map(v => v.id);
  const short = id => /** @type {View} */ (id.slice(VIEW.length));
  const translate = (/** @type {Record<string, string>} */ strings) => Object.fromEntries(
    [...commands.map(c => [c.command, c.title]), ...names.map(v => [short(v.id), v.name])]
      .map(([id, name]) => [id, strings[name.slice(1, -1)] ?? nls.en[name.slice(1, -1)]]),
  );
  const entries = name => /** @type {MenuEntry[]} */ ([...menus[name]]).sort(byGroup);

  const title = entries('view/title').flatMap(({ command, when }) => {
    const shownIn = hasUpstream => viewIds.filter(view => evaluateWhen(when, values({ view, 'gitGraphPlus.currentBranchHasUpstream': String(hasUpstream) })));
    const [withUpstream, without] = [shownIn(true), shownIn(false)];
    const button = { command, icon: icons.get(command) ?? 'circle' };
    if (String(withUpstream) === String(without)) return [{ ...button, views: withUpstream.map(short) }];
    return [[withUpstream, true], [without, false]].filter(([shown]) => shown.length)
      .map(([shown, hasUpstream]) => ({ ...button, views: shown.map(short), hasUpstream }));
  });

  const item = entries('view/item/context').map(({ command, when, group }) => {
    const shown = viewIds.map(view => ({ view, contexts: CONTEXTS.filter(viewItem => evaluateWhen(when, values({ view, viewItem }))) })).filter(v => v.contexts.length);
    if (shown.length !== 1) throw new Error(`${command} is in the menus of ${shown.length} views: ${when}`);
    return { command, icon: icons.get(command), view: short(shown[0].view), contexts: shown[0].contexts, group: group.split('@')[0], inline: group.startsWith('inline') };
  });
  return { labels: { en: translate(nls.en), ko: translate(nls.ko), zh: translate(nls.zh) }, title, item };
}
