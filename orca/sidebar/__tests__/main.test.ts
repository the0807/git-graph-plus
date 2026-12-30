import { beforeEach, describe, expect, it, vi } from 'vitest';

const connection = vi.hoisted(() => ({ show: vi.fn(), shown: vi.fn(), hidden: vi.fn(), toggle: vi.fn(), run: vi.fn(), click: vi.fn(), retry: vi.fn(), chooseServer: vi.fn() }));
const page = vi.hoisted(() => ({ applyTheme: vi.fn(), stylePage: vi.fn(), visible: true }));
vi.mock('../connection', () => ({ SidebarConnection: vi.fn(function () { return connection; }) }));
vi.mock('../Sidebar.svelte', () => ({ default: () => {} }));
vi.mock('../../frame/page', () => ({ applyTheme: page.applyTheme, stylePage: page.stylePage, isVisible: () => page.visible }));

describe('the sidebar panel', () => {
  const handlers = new Map<string, (event: unknown) => void>();

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    handlers.clear();
    document.body.innerHTML = '<div id="app"></div>';
    vi.stubGlobal('orca', { locale: 'ko', plugin: {}, on: (event: string, handler: (event: unknown) => void) => handlers.set(event, handler) });
    await import('../main');
  });

  it('follows the workspace, the theme and whether it is in view', () => {
    expect(page.stylePage).toHaveBeenCalledWith('ko');
    const context = { workspaceId: 'w1' };
    handlers.get('workspace.changed')!({ context });
    expect(connection.show).toHaveBeenCalledWith(context);
    handlers.get('theme')!(undefined);
    expect(page.applyTheme).toHaveBeenCalled();
    page.visible = false;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(connection.hidden).toHaveBeenCalled();
    page.visible = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(connection.shown).toHaveBeenCalled();
  });
});
