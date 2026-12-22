import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { InstallPlan } from '../../utils/git-flow-installer';

const H = vi.hoisted(() => ({
  ask: vi.fn<(...args: unknown[]) => Promise<string | undefined>>(),
  openExternal: vi.fn(),
  sendText: vi.fn(),
  writeText: vi.fn(async (_text: string) => {}),
  plan: null as InstallPlan | null,
}));
vi.mock('vscode', () => ({
  l10n: { t: (key: string) => key },
  window: { showInformationMessage: H.ask },
  env: { openExternal: H.openExternal, clipboard: { writeText: H.writeText } },
  Uri: { parse: (url: string) => url },
}));
vi.mock('../../utils/l10n', () => ({ t: (key: string, ...args: unknown[]) => [key, ...args].join(' ') }));
vi.mock('../../utils/git-flow-installer', () => ({ GIT_FLOW_DOWNLOAD_URL: 'https://download', gitFlowInstallPlan: () => H.plan }));
vi.mock('../repo-terminal', () => ({ repoTerminal: () => ({ show: vi.fn(), sendText: H.sendText }) }));

import { installGitFlow } from '../install-git-flow';
import { setHostActions } from '../../host/host-actions';
import { vscodeHostActions } from '../../host/vscode-host-actions';

setHostActions(vscodeHostActions);

describe('installGitFlow', () => {
  beforeEach(() => { vi.clearAllMocks(); H.plan = { command: 'brew install git-flow-next' }; });

  it('runs the command only after it was shown and agreed to', async () => {
    H.ask.mockResolvedValueOnce(undefined);
    await installGitFlow('/repo');
    expect(H.sendText).not.toHaveBeenCalled();

    H.ask.mockResolvedValueOnce('flowInstallRun');
    await installGitFlow('/repo');
    expect(H.ask).toHaveBeenLastCalledWith('flowInstallTitle',
      { modal: true, detail: expect.stringContaining('brew install git-flow-next') as string }, 'flowInstallRun', 'flowInstallDownload');
    expect(H.sendText).toHaveBeenCalledWith('brew install git-flow-next');
  });

  it('has the user run the command where no terminal can be opened', async () => {
    setHostActions({ ...vscodeHostActions, runInTerminal: null });
    try {
      H.ask.mockResolvedValueOnce('copyCommand');
      await installGitFlow('/repo');
      expect(H.ask).toHaveBeenCalledWith('flowInstallTitle',
        { modal: true, detail: expect.stringContaining('commandToRun brew install git-flow-next') as string }, 'copyCommand', 'flowInstallDownload');
      expect(H.writeText).toHaveBeenCalledWith('brew install git-flow-next');
      expect(H.sendText).not.toHaveBeenCalled();
    } finally {
      setHostActions(vscodeHostActions);
    }
  });

  it('opens the download page when asked to, the only choice without a package manager', async () => {
    H.ask.mockResolvedValue('flowInstallDownload');
    await installGitFlow('/repo');
    H.plan = null;
    await installGitFlow('/repo');
    expect(H.ask.mock.lastCall?.slice(2)).toEqual(['flowInstallDownload']);
    expect(H.openExternal.mock.calls).toEqual([['https://download'], ['https://download']]);
    expect(H.sendText).not.toHaveBeenCalled();
  });
});
