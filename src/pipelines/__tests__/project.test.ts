import { describe, expect, it } from 'vitest';
import { projectFor } from '../project';

describe('projectFor', () => {
  it('finds the project and its API', () => {
    const cases: [string, unknown, string, string, string, string][] = [
      ['git@github.com:o/r.git', {}, 'github', 'https://api.github.com', 'o/r', 'https://api.github.com/graphql'],
      ['ssh://git@ssh.github.com:443/o/r.git', {}, 'github', 'https://api.github.com', 'o/r', 'https://api.github.com/graphql'],
      ['https://git.corp.example:8443/o/r', { 'git.corp.example': 'github' }, 'github', 'https://git.corp.example:8443/api/v3', 'o/r', 'https://git.corp.example:8443/api/graphql'],
      ['https://corp.ghe.com/o/r', { 'corp.ghe.com': 'github' }, 'github', 'https://api.corp.ghe.com', 'o/r', 'https://api.corp.ghe.com/graphql'],
      ['git@gitlab.com:a/b/c.git', {}, 'gitlab', 'https://gitlab.com/api/v4', 'a/b/c', 'https://gitlab.com/api/graphql'],
      ['http://gitlab.local:8080/a/b.git', {}, 'gitlab', 'http://gitlab.local:8080/api/v4', 'a/b', 'http://gitlab.local:8080/api/graphql'],
    ];
    for (const [url, hosts, forge, apiBase, path, graphqlUrl] of cases) {
      expect(projectFor(url, hosts), url).toMatchObject({ forge, apiBase, path, graphqlUrl });
    }
    expect(projectFor('git@gitlab.com:a/b/c.git')?.webUrl).toBe('https://gitlab.com/a/b/c');
  });

  it('has none for another forge, an unknown host or a path', () => {
    for (const url of ['git@bitbucket.org:o/r.git', 'https://codeberg.org/o/r', 'https://git.example.com/o/r', '/srv/repo.git', '',
      // Its host ends up in a command for the user's terminal.
      'https://gitlab;id/o/r', 'https://gitlab$(id)/o/r', 'git@gitlab`id`.com:o/r.git', 'git@-gitlab.com:o/r.git']) {
      expect(projectFor(url), url).toBeNull();
    }
  });
});
