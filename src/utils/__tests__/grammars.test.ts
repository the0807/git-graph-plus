import { describe, it, expect } from 'vitest';
import { join } from 'path';
import { collectGrammars, loadGrammarBundle } from '../grammars';

const ext = (root: string, grammars: unknown[]) => ({ extensionPath: root, packageJSON: { contributes: { grammars } } });

describe('collectGrammars', () => {
  it('resolves grammar paths and keeps the first contribution per scope', () => {
    const out = collectGrammars([
      ext('/a', [{ language: 'vue', scopeName: 'source.vue', path: './vue.json' }, { scopeName: 'source.css', path: './css.json' }]),
      ext('/b', [{ language: 'css', scopeName: 'source.css', path: './other.json' }]),
    ]);
    expect(out).toEqual([
      { language: 'vue', scopeName: 'source.vue', path: join('/a', 'vue.json') },
      { language: undefined, scopeName: 'source.css', path: join('/a', 'css.json') },
    ]);
  });
});

describe('loadGrammarBundle', () => {
  const grammars = [
    { language: 'vue', scopeName: 'source.vue', path: '/g/vue.json' },
    { language: 'css', scopeName: 'source.css', path: '/g/css.json' },
    { language: 'js', scopeName: 'source.js', path: '/g/js.tmLanguage' },
    { language: 'loop', scopeName: 'source.loop', path: '/g/loop.json' },
  ];
  const files: Record<string, string> = {
    '/g/vue.json': JSON.stringify({ scopeName: 'source.vue', patterns: [{ include: 'source.css' }, { include: 'source.js' }, { include: '#local' }, { include: '$self' }], repository: {} }),
    '/g/css.json': JSON.stringify({ scopeName: 'source.css', patterns: [{ include: 'source.vue#x' }] }),
    '/g/loop.json': JSON.stringify({ scopeName: 'source.loop', patterns: [{ include: 'source.loop' }] }),
  };
  const read = async (p: string) => { if (!(p in files)) throw new Error('ENOENT'); return files[p]; };

  it('returns the language grammar first plus the JSON grammars it includes', async () => {
    const regs = (await loadGrammarBundle('vue', grammars, read))!;
    expect(regs.map(r => [r.name, r.scopeName])).toEqual([['vue', 'source.vue'], ['css', 'source.css']]);
  });

  it('handles self-referencing grammars without looping', async () => {
    const regs = (await loadGrammarBundle('loop', grammars, read))!;
    expect(regs).toHaveLength(1);
  });

  it('returns null for unknown languages and non-JSON grammars', async () => {
    expect(await loadGrammarBundle('nope', grammars, read)).toBeNull();
    expect(await loadGrammarBundle('js', grammars, read)).toBeNull();
  });

  it('uses a 1MB default dependency budget', async () => {
    const big = 'x'.repeat(1_100_000);
    const regs = (await loadGrammarBundle('vue', grammars, async p => (p === '/g/css.json'
      ? JSON.stringify({ scopeName: 'source.css', big })
      : read(p))))!;
    expect(regs.map(r => r.scopeName)).toEqual(['source.vue']);
  });

  it('stops adding dependencies past the size budget', async () => {
    const regs = (await loadGrammarBundle('vue', grammars, read, files['/g/vue.json'].length + 1))!;
    expect(regs.map(r => r.scopeName)).toEqual(['source.vue']);
  });
});
