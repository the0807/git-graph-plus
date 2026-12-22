import { readdir, readFile } from 'fs/promises';
import { homedir } from 'os';
import { basename, dirname, isAbsolute, join } from 'path';

const PATTERN = /[*?]/;

/** The files an `Include` names. A pattern in a folder's name, which is
 *  rare, is not followed. */
async function included(pattern: string, folder: string): Promise<string[]> {
  const path = pattern.replace(/^~(?=[\\/])/, homedir());
  const file = isAbsolute(path) ? path : join(folder, path);
  if (!PATTERN.test(file)) return [file];
  if (PATTERN.test(dirname(file))) return [];
  const source = basename(file).replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.');
  const name = new RegExp(`^${source}$`);
  const entries = await readdir(dirname(file)).catch(() => []);
  return entries.filter(entry => name.test(entry)).sort().map(entry => join(dirname(file), entry));
}

/** The servers named in the user's ssh config, in its order. `Include` is
 *  followed; patterns are left out. Empty when there is no config. */
export async function sshAliases(config = join(homedir(), '.ssh', 'config')): Promise<string[]> {
  const folder = dirname(config);
  const seen = new Set<string>();
  const names = new Set<string>();
  const read = async (file: string): Promise<void> => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = await readFile(file, 'utf8').catch(() => '');
    for (const line of text.split(/\r?\n/)) {
      const [, key, rest] = /^\s*(\w+)(?:\s*=\s*|\s+)(.*)$/.exec(line) ?? [];
      const words = () => [...rest.matchAll(/"([^"]*)"|(#.*)|([^\s"]+)/g)].flatMap(([, quoted, , plain]) => quoted ?? plain ?? []);
      if (/^host$/i.test(key)) {
        // One that starts with `-` would be an option.
        for (const name of words()) if (name && !/[*?!]/.test(name) && !name.startsWith('-')) names.add(name);
      } else if (/^include$/i.test(key)) {
        for (const pattern of words()) for (const next of await included(pattern, folder)) await read(next);
      }
    }
  };
  await read(config);
  return [...names];
}
