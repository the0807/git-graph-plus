// Checks the built plugin against what Orca accepts, and that it loads.
import { readdir, readFile, stat } from 'fs/promises';
import { dirname, extname, join, relative, sep } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { imageProblems } from './check-images.mjs';

const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'dist-orca');
/** Orca's limits for one plugin. */
const MAX_FILES = 2_000;
const MAX_BYTES = 50 * 1024 * 1024;

/** Orca's directory (https://orca.dev/plugins/add) leaves out a plugin with
 *  other binaries, TTF and OTF fonts included. '' is LICENSE. */
const FILE_TYPES = new Set(['', '.css', '.html', '.js', '.json', '.mjs', '.png', '.svg', '.woff']);

const problems = [];

const entries = await readdir(OUT, { recursive: true, withFileTypes: true });
const files = entries.filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const sizes = await Promise.all(files.map(async f => (await stat(f)).size));
const bytes = sizes.reduce((sum, size) => sum + size, 0);
if (files.length > MAX_FILES) problems.push(`${files.length} files, over ${MAX_FILES}`);
if (bytes > MAX_BYTES) problems.push(`${bytes} bytes, over ${MAX_BYTES}`);

for (const file of files) {
  if (!FILE_TYPES.has(extname(file))) problems.push(`${relative(OUT, file)} is not a file type Orca's directory is known to accept`);
}

const present = new Set(files.map(f => relative(OUT, f).split(sep).join('/')));
const manifest = JSON.parse(await readFile(join(OUT, 'orca-plugin.json'), 'utf8'));
const named = [manifest.main, manifest.icon, ...manifest.contributes.customEditors.flatMap(e => [e.entry, e.icon]), ...manifest.contributes.panels.map(p => p.entry)];
for (const file of named) {
  if (!present.has(file)) problems.push(`the manifest names ${file}, which is missing`);
}
problems.push(...await imageProblems(manifest, path => readFile(join(OUT, path))));
// Every file the pages load by a relative URL.
for (const [folder, fromScript] of [['frame', ['../web/main.js', '../icons/file-icons.js']], ['sidebar', []]]) {
  const html = await readFile(join(OUT, folder, 'index.html'), 'utf8');
  const loaded = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]);
  for (const url of [...loaded, ...fromScript]) {
    const file = new URL(url, `file:///${folder}/`).pathname.slice(1);
    if (!present.has(file)) problems.push(`${folder}/index.html loads ${file}, which is missing`);
  }
}

const worker = await readFile(join(OUT, 'worker.mjs'), 'utf8');
if (/(?:from|import|require\()\s*["']vscode["']/.test(worker)) problems.push('worker.mjs still imports vscode');
const { default: activate } = await import(pathToFileURL(join(OUT, 'worker.mjs')).href);
if (typeof activate !== 'function') problems.push('worker.mjs has no default export to activate');

if (problems.length) {
  for (const problem of problems) console.error(`dist-orca: ${problem}`);
  process.exit(1);
}
console.log(`dist-orca: ${files.length} files, ${(bytes / 1024 / 1024).toFixed(1)} MiB`);
