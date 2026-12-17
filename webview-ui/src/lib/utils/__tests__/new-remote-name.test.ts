import { describe, it, expect, beforeEach } from 'vitest';
import { newRemoteNameError } from '../new-remote-name';
import { i18n } from '../../i18n/index.svelte';

beforeEach(() => i18n.setLocale('en'));

describe('newRemoteNameError', () => {
  const remotes = [{ name: 'origin' }];

  it('accepts a free, valid name, and leaves an empty one to the disabled button', () => {
    expect(newRemoteNameError('upstream', remotes)).toBeNull();
    expect(newRemoteNameError('  ', remotes)).toBeNull();
  });

  it('rejects a name already taken', () => {
    expect(newRemoteNameError(' origin ', remotes)).toContain('origin');
  });

  it('rejects what git would refuse: spaces, a leading dash, forbidden characters', () => {
    for (const bad of ['my fork', '-x', 'a:b']) expect(newRemoteNameError(bad, remotes)).not.toBeNull();
  });
});
