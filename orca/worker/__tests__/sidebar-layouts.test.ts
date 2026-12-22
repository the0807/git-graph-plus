import { expect, it } from 'vitest';
import type { JsonValue, StorageApi } from '../orca-api';
import { SidebarLayouts } from '../sidebar-layouts';
import { fakeOrca } from './fake-orca';

const CLOSED = ['remotes', 'tags', 'stashes', 'worktrees'];
const reload = (storage: StorageApi) => SidebarLayouts.load(storage);

it('keeps the layouts of the 20 repositories used last', async () => {
  const { storage } = fakeOrca().api;
  const layouts = await reload(storage);
  for (let i = 0; i < 21; i++) await layouts.save(`/repo${i}`, { collapsed: ['tags'], opened: [`branches/${i}`] });
  await layouts.save('/repo1', { collapsed: [], opened: [] });
  await layouts.save('/repo21', { collapsed: [], opened: [] });
  const again = await reload(storage);
  expect(again.of('/repo0')).toEqual({ collapsed: CLOSED, opened: [] });
  expect(again.of('/repo1')).toEqual({ collapsed: [], opened: [] });
  expect(again.of('/repo2')).toEqual({ collapsed: CLOSED, opened: [] });
  expect(again.of('/repo3')).toEqual({ collapsed: ['tags'], opened: ['branches/3'] });
});

it.each<[JsonValue]>([['text'], [[1, null, { repo: '/a' }, { repo: '/a', collapsed: ['nothing', 'tags'], opened: [3, 'x'] }]]])('reads past what it cannot use: %j', async stored => {
  const layouts = await reload(fakeOrca([], { sidebar: stored }).api.storage);
  expect(layouts.of('/b')).toEqual({ collapsed: CLOSED, opened: [] });
  if (Array.isArray(stored)) expect(layouts.of('/a')).toEqual({ collapsed: ['tags'], opened: ['x'] });
});
