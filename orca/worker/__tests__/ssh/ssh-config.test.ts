import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sshAliases } from '../../ssh/ssh-config';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ggp-ssh-config-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const write = (name: string, text: string) => writeFileSync(join(dir, name), text);

describe('sshAliases', () => {
  it('lists the names, and leaves out patterns', async () => {
    write('config', '# Host no\nHost web db # Host no\r\n  HostName 10.0.0.1\nhost=api\nHost * !bad w?b "with space"\nMatch host x\nHostKeyAlias no\nHost web -x\n');
    expect(await sshAliases(join(dir, 'config'))).toEqual(['web', 'db', 'api', 'with space']);
  });

  it('follows Include, also with a pattern, and not in a circle', async () => {
    mkdirSync(join(dir, 'conf.d'));
    write('config', `Include conf.d/*.conf "${join(dir, 'more')}" missing\nHost last\n`);
    write('conf.d/b.conf', 'Host b\n');
    write('conf.d/a.conf', 'Host a\nInclude config\n');
    write('conf.d/c.txt', 'Host c\n');
    write('more', 'Host more\n');
    expect(await sshAliases(join(dir, 'config'))).toEqual(['a', 'b', 'more', 'last']);
  });

  it('is empty without a config', async () => {
    expect(await sshAliases(join(dir, 'config'))).toEqual([]);
  });
});
