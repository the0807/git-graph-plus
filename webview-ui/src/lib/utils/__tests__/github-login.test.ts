import { describe, it, expect } from 'vitest';
import { githubLoginFromEmail, displayName, personTooltip } from '../github-login';

describe('githubLoginFromEmail', () => {
  it('reads the login from id+login noreply emails', () => {
    expect(githubLoginFromEmail('583231+octocat@users.noreply.github.com')).toBe('octocat');
  });
  it('reads the login from legacy noreply emails', () => {
    expect(githubLoginFromEmail('octocat@users.noreply.github.com')).toBe('octocat');
  });
  it('is null for other emails and look-alike domains', () => {
    expect(githubLoginFromEmail('alice@example.com')).toBeNull();
    expect(githubLoginFromEmail('1+x@users.noreply.github.com.evil.test')).toBeNull();
    expect(githubLoginFromEmail('')).toBeNull();
  });
});

describe('displayName', () => {
  it('shows the GitHub login for noreply emails, the git name otherwise', () => {
    expect(displayName('Mona Lisa', '583231+octocat@users.noreply.github.com')).toBe('octocat');
    expect(displayName('Alice', 'alice@example.com')).toBe('Alice');
  });
});

describe('personTooltip', () => {
  it('shows the name and email, or just the name without an email', () => {
    expect(personTooltip('Alice', 'alice@example.com')).toBe('Alice <alice@example.com>');
    expect(personTooltip('Mona Lisa', '583231+octocat@users.noreply.github.com')).toBe('octocat <583231+octocat@users.noreply.github.com>');
    expect(personTooltip('Alice', '')).toBe('Alice');
  });
});
