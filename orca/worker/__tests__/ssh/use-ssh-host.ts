import { afterAll } from 'vitest';
import { setRepoHostSource } from '../../../../src/git/current-host';
import { connectSshHost } from '../../ssh/ssh-repo-host';
import { ShellPool } from '../../ssh/shell-pool';
import { connectHost } from '../../vscode';
import { localSh } from './test-shell';

// With GGP_TEST_HOST=ssh the git modules' integration tests reach their
// repositories as those on a server, through a shell on this machine.
connectHost({ language: 'en', root: '/', openSourceControl: async () => {}, log: () => {} });
const pool = new ShellPool(localSh()!, []);
const host = await connectSshHost('ssh:test', pool);
setRepoHostSource(() => host);
afterAll(() => pool.dispose());
