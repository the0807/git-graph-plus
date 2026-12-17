import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_MODAL_DEFAULTS, MODAL_DEFAULT_ENUMS, resolveModalDefaults } from '../modal-defaults';

type Prop = { default?: unknown; enum?: string[] };
type Section = { properties?: Record<string, Prop> };

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../../../package.json'), 'utf8'));
const sections: Section[] = Array.isArray(pkg.contributes.configuration)
  ? pkg.contributes.configuration
  : [pkg.contributes.configuration];
const declared = new Map<string, unknown>();
const declaredEnums = new Map<string, string[]>();
for (const s of sections) {
  for (const [key, prop] of Object.entries(s.properties ?? {})) {
    if (!key.startsWith('gitGraphPlus.defaults.')) continue;
    const name = key.slice('gitGraphPlus.defaults.'.length);
    declared.set(name, prop.default);
    if (prop.enum) declaredEnums.set(name, prop.enum);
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

describe('MODAL_DEFAULT_ENUMS', () => {
  it('lists exactly the choice settings, with the values package.json declares', () => {
    expect(Object.fromEntries(Object.entries(MODAL_DEFAULT_ENUMS).map(([k, v]) => [k, [...v].sort()])))
      .toEqual(Object.fromEntries([...declaredEnums].map(([k, v]) => [k, [...v].sort()])));
  });
});

describe('resolveModalDefaults', () => {
  it('returns the hardcoded defaults when given nothing', () => {
    expect(resolveModalDefaults(undefined)).toEqual(DEFAULT_MODAL_DEFAULTS);
  });

  it('fills missing fields in a partial modal object from fallbacks', () => {
    const out = resolveModalDefaults({ push: { force: 'force' } });
    expect(out.push).toEqual({ force: 'force', setUpstream: true, allTags: false });
  });

  it('rejects an invalid enum value and falls back to the default', () => {
    const out = resolveModalDefaults({ reset: { mode: 'nuke' } });
    expect(out.reset.mode).toBe('mixed');
  });

  it('coerces non-boolean values to the fallback boolean', () => {
    const out = resolveModalDefaults({ pull: { rebase: 'yes' } });
    expect(out.pull.rebase).toBe(true); // fallback, not truthy-coerced
  });

  it('ignores unknown modal keys', () => {
    const out = resolveModalDefaults({ bogus: { x: 1 } });
    expect(out).toEqual(DEFAULT_MODAL_DEFAULTS);
  });

  it('accepts a real boolean override for a boolean field', () => {
    const out = resolveModalDefaults({ pull: { rebase: false, stash: true } });
    expect(out.pull.rebase).toBe(false);
    expect(out.pull.stash).toBe(true);
  });
});

