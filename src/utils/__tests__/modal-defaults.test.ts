import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_MODAL_DEFAULTS } from '../modal-defaults';

type Prop = { default?: unknown };
type Section = { properties?: Record<string, Prop> };

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8'));
const sections: Section[] = Array.isArray(pkg.contributes.configuration)
  ? pkg.contributes.configuration
  : [pkg.contributes.configuration];
const declared = new Map<string, unknown>();
for (const s of sections) {
  for (const [key, prop] of Object.entries(s.properties ?? {})) {
    if (key.startsWith('gitGraphPlus.defaults.')) declared.set(key.slice('gitGraphPlus.defaults.'.length), prop.default);
  }
}

describe('DEFAULT_MODAL_DEFAULTS', () => {
  const flat = Object.entries(DEFAULT_MODAL_DEFAULTS).flatMap(([section, fields]) =>
    Object.entries(fields as Record<string, unknown>).map(([k, v]) => [`${section}.${k}`, v] as const));

  it('covers exactly the gitGraphPlus.defaults.* settings', () => {
    expect(flat.map(([k]) => k).sort()).toEqual([...declared.keys()].sort());
  });

  it.each(flat)('%s matches the default declared in package.json', (key, value) => {
    expect(value).toEqual(declared.get(key));
  });
});
