import { describe, it, expect } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import type { LoginOffer } from '../../../../../src/pipelines/types';
import { postFromHost } from '../../../__tests__/host-reply';
import { tick } from 'svelte';
import PipelineConnect from '../PipelineConnect.svelte';

const LOGIN = 'glab auth login --hostname gitlab.com';
const offer = (change: Partial<LoginOffer> & { installed?: boolean; install?: string | null } = {}): LoginOffer => ({
  canSignIn: change.canSignIn ?? false, canRunInTerminal: change.canRunInTerminal ?? true,
  cli: { name: 'glab', installed: change.installed ?? false, install: change.install === undefined ? 'brew install glab' : change.install, login: LOGIN },
});
const posted = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: unknown });

function show(login: LoginOffer) {
  const { container } = render(PipelineConnect, { host: 'gitlab.com', webUrl: 'https://gitlab.com/o/r', login });
  return {
    codes: [...container.querySelectorAll('code')].map(c => c.textContent),
    buttons: [...container.querySelectorAll('button')].map(b => b.getAttribute('aria-label') ?? b.textContent!.trim()),
    click: (name: string) => fireEvent.click([...container.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent!.trim()) === name)!),
    container,
  };
}

describe('PipelineConnect', () => {
  it('offers what this machine can do', () => {
    expect(show(offer({ canSignIn: true, installed: true }))).toMatchObject({ codes: [LOGIN], buttons: ['Sign in to GitHub', 'Open in Browser', 'Copy command', 'Run in Terminal', 'Check again'] });
    expect(show(offer())).toMatchObject({ codes: ['brew install glab', LOGIN], buttons: ['Copy command', 'Run in Terminal', 'Copy command', 'Run in Terminal', 'Check again', 'Open in Browser'] });
    expect(show(offer({ installed: true }))).toMatchObject({ codes: [LOGIN] });
    expect(show(offer({ installed: true, canRunInTerminal: false })).buttons).toEqual(['Copy command', 'Check again', 'Open in Browser']);
    expect(show(offer({ install: null })).buttons[0]).toBe('Open the download page');
  });

  it('runs or copies the command it shows', async () => {
    const { container, click } = show(offer());
    const run = [...container.querySelectorAll('button')].filter(b => b.textContent!.includes('Terminal'));
    await fireEvent.click(run[0]);
    await fireEvent.click(run[1]);
    await click('Copy command');
    expect(posted()).toEqual([
      { type: 'connectPipelines', payload: { how: 'install' } }, { type: 'connectPipelines', payload: { how: 'login' } },
      { type: 'copyToClipboard', payload: { text: 'brew install glab' } },
    ]);
  });

  it('can\'t be asked to check twice at once', async () => {
    const { container, click } = show(offer());
    await click('Check again');
    const check = [...container.querySelectorAll('button')].find(b => b.textContent!.includes('Check again'))!;
    expect([posted(), check.disabled]).toEqual([[{ type: 'connectPipelines', payload: { how: 'retry' } }], true]);
    postFromHost('error', { message: 'x', source: 'connectPipelines' });
    await tick();
    expect(check.disabled).toBe(false);
  });
});
