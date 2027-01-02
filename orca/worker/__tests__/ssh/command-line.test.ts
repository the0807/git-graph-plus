import { execFileSync } from 'child_process';
import { describe, expect, it } from 'vitest';
import { commandLine } from '../../ssh/command-line';
import { localSh } from './test-shell';

describe('commandLine', () => {
  it('is one line on Windows, which runs only the first', () => {
    expect(commandLine(' ssh ^\r\n-T `\n  -v \\\n web\nsh\n', 'win32')).toBe('ssh -T -v web sh');
  });

  const sh = localSh();
  it.skipIf(!sh).each([
    ['export GGP_X=ran\necho $GGP_X\n', 'two commands'],
    ['echo `echo ran`\n', 'a backtick at the end, which is no mark there'],
    ['echo \\\n  ran', 'a command split over lines'],
  ])('keeps the meaning of %j elsewhere: %s', command => {
    expect(execFileSync(sh!, ['-c', commandLine(command, 'linux')], { encoding: 'utf8' })).toBe('ran\n');
  });
});
