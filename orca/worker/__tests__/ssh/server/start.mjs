// SSH servers to test against, in Docker.
//   node start.mjs [--delay <ms>]   start them; prints the ssh config to use
//   node start.mjs stop             remove them, their images and their key
// Then: GGP_SSH_CONFIG=<config> npx vitest run --project orca orca/worker/__tests__/ssh
import { execFileSync } from 'child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = join(tmpdir(), 'ggp-ssh-servers');
const SERVERS = [{ name: 'ggp-alpine', file: 'alpine.Dockerfile', port: 42222 }, { name: 'ggp-ubuntu', file: 'ubuntu.Dockerfile', port: 42223 }];

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryDocker = (...args) => { try { docker(...args); } catch { /* not there */ } };

if (process.argv[2] === 'stop') {
  for (const { name } of SERVERS) {
    tryDocker('rm', '-f', name);
    tryDocker('rmi', name);
  }
  rmSync(DIR, { recursive: true, force: true });
} else {
  const delay = process.argv[2] === '--delay' ? Number(process.argv[3]) : 0;
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  cpSync(HERE, DIR, { recursive: true });
  const key = join(DIR, 'key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'ggp-test', '-f', key]);
  const knownHosts = join(DIR, 'known_hosts');
  let config = '';
  let known = '';
  for (const { name, file, port } of SERVERS) {
    tryDocker('rm', '-f', name);
    docker('build', '-q', '-t', name, '-f', join(DIR, file), DIR);
    docker('run', '-d', '--name', name, '--cap-add', 'NET_ADMIN', '-p', `127.0.0.1:${port}:22`, name);
    if (delay) docker('exec', name, 'tc', 'qdisc', 'add', 'dev', 'eth0', 'root', 'netem', 'delay', `${delay}ms`);
    const [type, publicKey] = docker('exec', name, 'cat', '/etc/ssh/ssh_host_ed25519_key.pub').split(' ');
    known += `[127.0.0.1]:${port} ${type} ${publicKey}\n`;
    config += `Host ${name}\n  HostName 127.0.0.1\n  Port ${port}\n  User dev\n  IdentityFile "${key}"\n  IdentitiesOnly yes\n  UserKnownHostsFile "${knownHosts}"\n`;
  }
  writeFileSync(knownHosts, known);
  writeFileSync(join(DIR, 'config'), config);
  console.log(join(DIR, 'config'));
  console.log(readFileSync(join(DIR, 'config'), 'utf8'));
}
