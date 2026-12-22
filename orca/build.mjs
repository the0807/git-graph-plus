// Builds the Orca plugin into dist-orca/, a folder Orca can load as it is.
import { execFile } from 'child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import * as esbuild from 'esbuild';
import { createFileIconPack } from './file-icons.mjs';
import { createManifest } from './manifest.mjs';
import { toWoff } from './woff.mjs';

const ORCA = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(ORCA);
const OUT = join(ROOT, 'dist-orca');
const WEBVIEW = join(ROOT, 'webview-ui');

await rm(OUT, { recursive: true, force: true });
await mkdir(join(OUT, 'frame'), { recursive: true });

const worker = esbuild.build({
  entryPoints: [join(ORCA, 'worker', 'main.ts')],
  bundle: true,
  outfile: join(OUT, 'worker.mjs'),
  format: 'esm',
  platform: 'node',
  target: 'node20',
  minify: true,
  // As in esbuild.config.mjs.
  mainFields: ['module', 'main'],
  alias: { vscode: join(ORCA, 'worker', 'vscode', 'index.ts') },
  // CommonJS dependencies call require(), which an ES module doesn't have.
  banner: { js: "import { createRequire as __createRequire } from 'module'; const require = __createRequire(import.meta.url);" },
  logLevel: 'warning',
});

const frame = esbuild.build({
  entryPoints: [join(ORCA, 'frame', 'main.ts')],
  bundle: true,
  outfile: join(OUT, 'frame', 'main.js'),
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  logLevel: 'warning',
});

// The same webview as the extension's, with relative URLs. Vite is run with
// node rather than through npx, which on Windows is a .cmd file.
const vite = (cwd, outDir) => promisify(execFile)(
  process.execPath,
  [join(WEBVIEW, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--base', './', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'warn'],
  { cwd },
);
const web = vite(WEBVIEW, join(OUT, 'web'));
const sidebar = vite(join(ORCA, 'sidebar'), join(OUT, 'sidebar'));

async function copyCodicons() {
  const from = join(ROOT, 'node_modules', '@vscode', 'codicons', 'dist');
  const to = join(OUT, 'codicons');
  const [css, font] = await Promise.all([readFile(join(from, 'codicon.css'), 'utf8'), readFile(join(from, 'codicon.ttf')), mkdir(to)]);
  const woffCss = css.replace(/url\("\.\/codicon\.ttf[^"]*"\) format\("truetype"\)/, 'url("./codicon.woff") format("woff")');
  if (woffCss === css) throw new Error('codicon.css no longer names codicon.ttf as expected');
  await Promise.all([writeFile(join(to, 'codicon.css'), woffCss), writeFile(join(to, 'codicon.woff'), toWoff(font))]);
}

async function packFileIcons() {
  const from = join(ROOT, 'node_modules', 'material-icon-theme');
  const to = join(OUT, 'icons');
  const [pack] = await Promise.all([createFileIconPack(from), mkdir(to)]);
  await Promise.all([
    writeFile(join(to, 'file-icons.js'), `export default ${JSON.stringify(pack)};\n`),
    cp(join(from, 'LICENSE'), join(to, 'LICENSE')),
  ]);
}

async function copyFiles() {
  const [pkg, nls] = await Promise.all(['package.json', 'package.nls.json'].map(async name => JSON.parse(await readFile(join(ROOT, name), 'utf8'))));
  await Promise.all([
    writeFile(join(OUT, 'orca-plugin.json'), `${JSON.stringify(createManifest(pkg, nls), null, 2)}\n`),
    cp(join(ORCA, 'frame', 'index.html'), join(OUT, 'frame', 'index.html')),
    copyCodicons(),
    packFileIcons(),
    cp(join(ROOT, 'l10n'), join(OUT, 'l10n'), { recursive: true }),
    cp(join(ORCA, 'assets', 'icon.png'), join(OUT, 'icon.png')),
    cp(join(ORCA, 'assets', 'tab-icon.png'), join(OUT, 'tab-icon.png')),
    cp(join(ORCA, 'assets', 'listing'), join(OUT, 'listing'), { recursive: true }),
    cp(join(ROOT, 'LICENSE'), join(OUT, 'LICENSE')),
  ]);
}

await Promise.all([worker, frame, web, sidebar, copyFiles()]);
// After Vite, which empties the folder first.
await cp(join(ORCA, 'sidebar', 'index.html'), join(OUT, 'sidebar', 'index.html'));
