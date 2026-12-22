import { mkdtempSync, realpathSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * A new temporary folder, by the path the plugin has for it. On Windows
 * `tmpdir()` can hold a short name (`RUNNER~1`) where git answers with the long
 * one, which only the native realpath gives, and VS Code's paths have their
 * drive letter in lower case.
 */
export function makeTempDir(prefix: string): string {
  return realpathSync.native(mkdtempSync(join(tmpdir(), prefix))).replace(/^[A-Z]:/, drive => drive.toLowerCase());
}
