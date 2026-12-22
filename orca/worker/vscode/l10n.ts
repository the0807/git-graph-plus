import { readFileSync } from 'fs';
import { join } from 'path';
import { getHost, logFailure } from './host';

/** The bundle for a locale; none for English, as in VS Code, where
 *  src/utils/l10n.ts fills in the text. */
function bundleName(language: string): string | null {
  const lang = language.toLowerCase().split(/[-_]/)[0];
  return lang === 'ko' ? 'bundle.l10n.ko.json' : lang === 'zh' ? 'bundle.l10n.zh-cn.json' : null;
}

const bundles = new Map<string, Record<string, string>>();

function load(file: string): Record<string, string> {
  let bundle = bundles.get(file);
  if (!bundle) {
    try {
      bundle = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    } catch (err) {
      logFailure(`cannot read ${file}`, err);
      bundle = {};
    }
    bundles.set(file, bundle);
  }
  return bundle;
}

export const l10n = {
  t(message: string, ...args: Array<string | number | boolean>): string {
    const { root, language } = getHost();
    const name = bundleName(language);
    const template = (name && load(join(root, 'l10n', name))[message]) || message;
    return template.replace(/\{(\d+)\}/g, (whole, i) => (Number(i) < args.length ? String(args[Number(i)]) : whole));
  },
};
