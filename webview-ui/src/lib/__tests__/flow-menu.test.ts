import { describe, it, expect, beforeEach, vi } from 'vitest';
import { commitFlowMenu, toolbarFlowMenu } from '../flow-menu';
import { flowStore } from '../stores/flow.svelte';
import { modalStore } from '../stores/modals.svelte';
import type { MenuAction } from '../../components/common/ContextMenu.svelte';
import type { FlowConfig, Ref } from '../types';
import { menuAction, menuLabels } from '../../__tests__/menu-items';
import { CLASSIC_FLOW, CUSTOM_FLOW, GITHUB_FLOW } from '../../__tests__/flow-config';

const use = (config: FlowConfig) => { flowStore.status = { cli: 'next', initialized: true, config }; };
/** Each entry's label, with its submenu's when it has one. */
const shape = (menu: MenuAction[]) => menu.map(i => (i.children ? [i.label, ...menuLabels(i.children)] : i.label));
const local = (...names: string[]): Ref[] => names.map(name => ({ type: 'branch', name }));

beforeEach(() => modalStore.closeAll());

describe('toolbarFlowMenu', () => {
  it('lists every type to start and branch to finish, its own types last and support never finished', () => {
    use(CUSTOM_FLOW);
    expect(shape(toolbarFlowMenu({ bugfix: ['bugfix/b'], 'ui-task': ['ui/u'], support: ['support/1.x'] }))).toEqual([
      ['Start Git Flow Branch', 'Feature', 'Bugfix', 'Release', 'Hotfix', 'Support', 'docs', 'ui-task'],
      ['Finish Git Flow Branch', 'bugfix/b', 'ui/u'],
    ]);
  });

  it('starts a single type without a submenu, and says "Workflow" for one of its own', () => {
    use(GITHUB_FLOW);
    expect(shape(toolbarFlowMenu({ feature: ['feature/x'] }))).toEqual(['Start Feature', ['Finish GitHub Flow Branch', 'feature/x']]);
    use({ ...CLASSIC_FLOW, bases: CLASSIC_FLOW.bases.slice(1) });
    expect(shape(toolbarFlowMenu({}))).toEqual([['Start Workflow Branch', 'Feature', 'Release', 'Hotfix']]);
  });

  it('opens the modal for the type and branch picked', () => {
    use(CLASSIC_FLOW);
    const openFlowFinish = vi.spyOn(modalStore, 'openFlowFinish');
    const [start, finish] = toolbarFlowMenu({ feature: ['feature/login'], hotfix: ['hotfix/2.1'] });
    menuAction(start.children, 'Hotfix').action();
    expect(modalStore.flowStart).toEqual({ show: true, flowType: 'hotfix' });
    menuAction(finish.children, 'hotfix/2.1').action();
    expect(openFlowFinish).toHaveBeenCalledWith('hotfix', 'hotfix/2.1');
  });
});

describe('commitFlowMenu', () => {
  it('offers what the local branches on the commit allow, named as in the toolbar', () => {
    use(CLASSIC_FLOW);
    expect([local('develop'), local('main'), local('feature/x', 'release/1'), local('main', 'develop'), local('other')]
      .map(refs => shape(commitFlowMenu(refs, false)))).toEqual([
      [['Start Git Flow Branch', 'Feature', 'Release']],
      ['Start Hotfix'],
      [['Finish Git Flow Branch', 'feature/x', 'release/1']],
      [['Start Git Flow Branch', 'Feature', 'Release', 'Hotfix']],
      [],
    ]);
  });

  it('is empty for remote branches, a detached HEAD, and a repository that cannot use a flow', () => {
    use(CLASSIC_FLOW);
    expect(commitFlowMenu([{ type: 'remote-branch', name: 'develop', remote: 'origin' }, { type: 'tag', name: 'main' }], false)).toEqual([]);
    expect(commitFlowMenu([{ type: 'head', name: 'develop' }], true)).toEqual([]);
    expect(commitFlowMenu([{ type: 'head', name: 'develop' }], false)).toHaveLength(1);
    for (const status of [null, { cli: 'next', initialized: false, config: null }, { cli: 'missing', initialized: true, config: CLASSIC_FLOW }] as const) {
      flowStore.status = status;
      expect(commitFlowMenu(local('develop'), false)).toEqual([]);
    }
  });
});
