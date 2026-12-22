import { spawn } from 'child_process';
import { posix, win32 } from 'path';

export interface RevealCommand { command: string; args: string[]; /** Windows: pass the arguments as they are. */ verbatim?: boolean }

/** The command that shows a file or folder in the OS file manager. */
export function revealCommand(platform: NodeJS.Platform, path: string): RevealCommand {
  switch (platform) {
    case 'darwin': return { command: 'open', args: ['-R', path] };
    // Explorer reads its command line itself, and wants only the path quoted.
    // A Windows path can't hold a quote.
    case 'win32': return { command: 'explorer.exe', args: [`/select,"${win32.normalize(path)}"`], verbatim: true };
    // Few Linux file managers can select a file.
    default: return { command: 'xdg-open', args: [posix.dirname(path)] };
  }
}

/** Rejects only when the file manager can't be started: Explorer exits with 1
 *  also when it worked. */
export function revealFile(path: string): Promise<void> {
  const { command, args, verbatim } = revealCommand(process.platform, path);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}
