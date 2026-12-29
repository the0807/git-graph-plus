import { describe, expect, it } from 'vitest';
import nls from '../../package.nls.json';
import pkg from '../../package.json';
import ownSettings from '../own-settings.json';
import { createSettings, LEFT_OUT } from '../settings-manifest.mjs';
import { JSON_SETTINGS } from '../worker/settings';

const settings = createSettings(pkg, nls);
const byKey = new Map(settings.map(s => [s.key, s]));

describe('createSettings', () => {
  it('offers every setting of the extension there is room for, and the plugin\'s own', () => {
    const own = pkg.contributes.configuration.flatMap(group => Object.keys(group.properties)).map(key => key.replace('gitGraphPlus.', ''));
    for (const key of LEFT_OUT) expect(own).toContain(key);
    expect([...byKey.keys()].sort()).toEqual([...own.filter(key => !LEFT_OUT.includes(key)), ...ownSettings.map(({ key }) => key)].sort());
    expect(settings.length).toBeLessThanOrEqual(64);
  });

  it('uses only what Orca\'s settings know', () => {
    for (const setting of settings) {
      expect(['string', 'number', 'integer', 'boolean']).toContain(setting.type);
      expect(typeof setting.default).toBe(setting.type === 'integer' ? 'number' : setting.type);
      if (setting.enum) expect(setting.enum).toContain(setting.default);
    }
    expect(byKey.get('timeout')).toMatchObject({ type: 'integer', default: 60, minimum: 1, maximum: 2147483 });
    expect(byKey.get('graphStyle')).toMatchObject({ type: 'string', default: 'rounded', enum: ['rounded', 'angular'] });
  });

  it('takes a list or map as JSON text', () => {
    for (const [key, { title }] of Object.entries(JSON_SETTINGS)) {
      expect(byKey.get(key)).toMatchObject({ type: 'string', multiline: true, default: '', title });
    }
  });

  it('names settings as VS Code does', () => {
    expect(byKey.get('graphStyle')?.title).toBe('Graph Style');
    expect(byKey.get('commitDetails.defaultTab')?.title).toBe('Commit Details: Default Tab');
    expect(byKey.get('defaults.push.setUpstream')?.title).toBe('Defaults › Push: Set Upstream');
  });

  it('describes them in plain text that fits Orca', () => {
    for (const { key, description } of settings) {
      expect(description, key).toMatch(/\S/);
      expect(description, key).not.toMatch(/`|\*\*|%\w+%|#gitGraphPlus|#files|VS Code|settings\.json/);
    }
    expect(byKey.get('repoLinkHosts')?.description).toContain('Auto Detect Repo Links');
  });

  it('names every choice of a list, within Orca\'s limit', () => {
    const lists = settings.filter(setting => setting.enum);
    expect(lists.length).toBeGreaterThan(10);
    for (const { key, enum: values, enumLabels } of lists) {
      expect(enumLabels, key).toHaveLength(values!.length);
      for (const label of enumLabels!) expect(label.length, label).toBeLessThanOrEqual(120);
    }
    expect(byKey.get('avatars')?.enumLabels?.[0]).toContain('Gravatar');
    expect(byKey.get('avatars')?.description).not.toContain('online:');
  });

  it('fails the build when a choice has no name', () => {
    const properties = { 'gitGraphPlus.graphStyle': { type: 'string', default: 'rounded', enum: ['rounded', 'wavy'], description: '%d%' } };
    expect(() => createSettings({ contributes: { configuration: [{ properties }] } }, { d: 'text' })).toThrow(/graphStyle.*wavy/);
  });

  it('fails the build when there are more settings than Orca takes', () => {
    const properties = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`gitGraphPlus.s${i}`, { type: 'boolean', default: true, description: '%d%' }]));
    expect(() => createSettings({ contributes: { configuration: [{ properties }] } }, { d: 'text' })).toThrow(/64/);
  });
});
