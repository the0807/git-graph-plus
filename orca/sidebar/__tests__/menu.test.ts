import { describe, it, expect, vi } from 'vitest';
import { inlineActions, menuItems, titleButtons } from '../menu';
import { menus, row } from './fixtures';

const labels = (items: ReturnType<typeof menuItems>) => items.map(i => (i.separator ? '-' : i.label));

describe('menuItems', () => {
  it('has the entries of VS Code\'s menu, in groups, with the deletions marked', () => {
    const run = vi.fn();
    const items = menuItems(menus, 'tags', row('tag:v1', { context: 'tag' }), 'en', run);
    expect(labels(items)).toEqual(['Show Tag Details', '-', 'Checkout Tag', 'Merge into Current Branch', '-', 'Push Tag to Remote', '-', 'Copy Tag Name', '-', 'Delete Tag', 'Delete Tag from Remote']);
    expect(items.filter(i => !i.separator && i.danger)).toHaveLength(2);
    const [details] = items;
    if (!details.separator) details.action();
    expect(run).toHaveBeenCalledWith('gitGraphPlus.showTagDetails');
  });

  it('is empty for a folder, and in the language of a regional locale', () => {
    expect(menuItems(menus, 'branches', row('branches/feat', { context: 'branch-folder' }), 'en', vi.fn())).toEqual([]);
    const [first] = menuItems(menus, 'tags', row('tag:v1', { context: 'tag' }), 'zh-CN', vi.fn());
    expect(first).toMatchObject({ label: menus.labels.zh['gitGraphPlus.showTagDetails'] });
  });
});

it('titleButtons offers Push or Publish', () => {
  const commands = (hasUpstream: boolean) => titleButtons(menus, 'branches', hasUpstream, 'en').map(b => b.command.slice(13));
  expect(commands(true)).toContain('push');
  expect(commands(true)).not.toContain('publishBranch');
  expect(commands(false)).toContain('publishBranch');
  expect(commands(false)).not.toContain('push');
});

it('inlineActions shows a remote\'s link button', () => {
  expect(inlineActions(menus, 'remotes', row('remote:origin', { context: 'remote' }), 'en')).toMatchObject([{ command: 'gitGraphPlus.openRemoteInBrowser', icon: 'link-external' }]);
  expect(inlineActions(menus, 'tags', row('tag:v1', { context: 'tag' }), 'en')).toEqual([]);
});
