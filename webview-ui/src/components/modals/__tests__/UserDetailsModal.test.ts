import { describe, it, expect, beforeEach, vi } from 'vitest';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import UserDetailsModal from '../UserDetailsModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import type { UserDetails } from '../../../lib/types';

const none = { name: null, email: null };

async function deliver(details: UserDetails) {
  replyToLatest('getUserDetails', 'userDetailsData', { details });
  await settle();
  await tick();
}

function setup() {
  const onClose = vi.fn();
  const onSave = vi.fn();
  const onRemove = vi.fn();
  const r = render(UserDetailsModal, { onClose, onSave, onRemove });
  const c = r.container;
  return {
    ...r, onClose, onSave, onRemove,
    nameInput: () => c.querySelector<HTMLInputElement>('#user-details-name')!,
    emailInput: () => c.querySelector<HTMLInputElement>('#user-details-email')!,
    scopeBtn: (v: 'local' | 'global') => c.querySelector<HTMLButtonElement>(`.choice-card[data-value="${v}"]`)!,
    saveBtn: () => c.querySelector<HTMLButtonElement>('button.primary')!,
    removeBtn: () => c.querySelector<HTMLButtonElement>('button.ud-remove'),
    identity: () => c.querySelector<HTMLElement>('.ud-identity')!,
  };
}

beforeEach(() => {
  i18n.setLocale('en');
  globalThis.__postedMessages = [];
});

describe('UserDetailsModal', () => {
  it('requests user details on mount and shows loading until they arrive', async () => {
    const s = setup();
    const types = globalThis.__postedMessages.map(m => (m.data as { type?: string }).type);
    expect(types).toContain('getUserDetails');
    expect(s.container.textContent).toContain('Loading');
    expect(s.nameInput()).toBeNull();
  });

  it('starts on local when the repo has a local identity and shows the effective one', async () => {
    const s = setup();
    await deliver({
      local: { name: 'Local', email: 'l@x.io' },
      global: { name: 'Global', email: 'g@x.io' },
      effective: { name: 'Local', email: 'l@x.io' },
    });
    expect(s.scopeBtn('local').getAttribute('aria-checked')).toBe('true');
    expect(s.nameInput().value).toBe('Local');
    expect(s.emailInput().value).toBe('l@x.io');
    expect(s.identity().textContent).toContain('Local');
    expect(s.identity().textContent).toContain('l@x.io');
    expect(s.identity().querySelector('.ud-source')?.textContent).toBe('local');
  });

  it('still starts on local (with empty fields) when only a global identity exists', async () => {
    const s = setup();
    await deliver({ local: none, global: { name: 'G', email: 'g@x.io' }, effective: { name: 'G', email: 'g@x.io' } });
    expect(s.scopeBtn('local').getAttribute('aria-checked')).toBe('true');
    expect(s.nameInput().value).toBe('');
    expect(s.identity().querySelector('.ud-source')?.textContent).toBe('global');
  });

  it('switching scope reloads the fields and warns when a local value overrides global', async () => {
    const s = setup();
    await deliver({
      local: { name: 'Local', email: null },
      global: { name: 'Global', email: 'g@x.io' },
      effective: { name: 'Local', email: 'g@x.io' },
    });
    expect(s.container.querySelector('.modal-warning')).toBeNull();
    await fireEvent.click(s.scopeBtn('global'));
    await tick();
    expect(s.nameInput().value).toBe('Global');
    expect(s.emailInput().value).toBe('g@x.io');
    expect(s.container.querySelector('.modal-warning')?.textContent).toContain('take precedence');
  });

  it('Save is disabled until both fields are filled and something changed', async () => {
    const s = setup();
    await deliver({ local: { name: 'A', email: 'a@x.io' }, global: none, effective: { name: 'A', email: 'a@x.io' } });
    expect(s.saveBtn().disabled).toBe(true); // unchanged
    await fireEvent.input(s.emailInput(), { target: { value: '' } });
    expect(s.saveBtn().disabled).toBe(true); // empty
    await fireEvent.input(s.emailInput(), { target: { value: '-a@x.io' } });
    expect(s.saveBtn().disabled).toBe(true); // flag-like
    await fireEvent.input(s.emailInput(), { target: { value: ' b@x.io ' } });
    expect(s.saveBtn().disabled).toBe(false);
  });

  it('Save sends the selected scope with trimmed values and closes', async () => {
    const s = setup();
    await deliver({ local: none, global: none, effective: none });
    await fireEvent.click(s.scopeBtn('global'));
    await fireEvent.input(s.nameInput(), { target: { value: ' Jane ' } });
    await fireEvent.input(s.emailInput(), { target: { value: 'jane@x.io' } });
    await fireEvent.click(s.saveBtn());
    expect(s.onSave).toHaveBeenCalledWith('global', 'Jane', 'jane@x.io');
    expect(s.onClose).toHaveBeenCalled();
  });

  it('Remove is shown only when the scope has a value and needs a second click', async () => {
    const s = setup();
    await deliver({ local: { name: 'A', email: 'a@x.io' }, global: none, effective: { name: 'A', email: 'a@x.io' } });
    await fireEvent.click(s.scopeBtn('global'));
    await tick();
    expect(s.removeBtn()).toBeNull();
    await fireEvent.click(s.scopeBtn('local'));
    await tick();
    await fireEvent.click(s.removeBtn()!);
    expect(s.onRemove).not.toHaveBeenCalled();
    expect(s.removeBtn()!.textContent).toContain('Remove?');
    await fireEvent.click(s.removeBtn()!);
    expect(s.onRemove).toHaveBeenCalledWith('local');
    expect(s.onClose).toHaveBeenCalled();
  });
});

describe('UserDetailsModal — identity summary', () => {
  it('labels a mixed effective identity with both sources', async () => {
    const s = setup();
    await deliver({
      local: { name: 'Local', email: null },
      global: { name: 'Global', email: 'g@x.io' },
      effective: { name: 'Local', email: 'g@x.io' },
    });
    expect(s.identity().querySelector('.ud-source')?.textContent).toBe('local + global');
  });

  it('labels values supplied by neither scope as other config', async () => {
    const s = setup();
    await deliver({ local: none, global: none, effective: { name: 'Sys', email: 's@x.io' } });
    expect(s.identity().querySelector('.ud-source')?.textContent).toBe('other config');
  });

  it('shows a not-set state when nothing is configured', async () => {
    const s = setup();
    await deliver({ local: none, global: none, effective: none });
    expect(s.scopeBtn('local').getAttribute('aria-checked')).toBe('true');
    expect(s.identity().classList.contains('unset')).toBe(true);
    expect(s.identity().querySelector('.ud-source')).toBeNull();
    expect(s.scopeBtn('local').textContent).toContain('Not set');
  });

  it('scope cards preview each scope and arrow keys switch between them', async () => {
    const s = setup();
    await deliver({ local: { name: 'L', email: 'l@x.io' }, global: { name: 'G', email: 'g@x.io' }, effective: { name: 'L', email: 'l@x.io' } });
    expect(s.scopeBtn('local').textContent).toContain('L');
    expect(s.scopeBtn('global').textContent).toContain('G');
    await fireEvent.keyDown(s.scopeBtn('local'), { key: 'ArrowRight' });
    expect(s.scopeBtn('global').getAttribute('aria-checked')).toBe('true');
    expect(s.nameInput().value).toBe('G');
  });

  it('warns (without blocking) when the email does not look like one', async () => {
    const s = setup();
    await deliver({ local: none, global: none, effective: none });
    await fireEvent.input(s.nameInput(), { target: { value: 'Jane' } });
    await fireEvent.input(s.emailInput(), { target: { value: 'jane' } });
    expect(s.container.querySelector('.modal-warning')?.textContent).toContain('does not look like');
    expect(s.saveBtn().disabled).toBe(false);
  });
});
