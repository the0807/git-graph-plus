import * as esbuild from 'esbuild';

const isWatch = process.argv.includes('--watch');

const ctx = await esbuild.context({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile: 'dist/extension.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  sourcemap: true,
  // The shipped bundle is parsed on every activation; keep watch builds readable.
  minify: !isWatch,
  target: 'node18',
  // Prefer ESM builds: jsonc-parser's UMD entry loads its modules with runtime
  // require('./impl/...') calls that esbuild can't bundle.
  mainFields: ['module', 'main'],
});

if (isWatch) {
  console.log('Watching for changes...');
  await ctx.watch();
} else {
  await ctx.rebuild();
  ctx.dispose();
}
