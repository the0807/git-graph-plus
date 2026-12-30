import { describe, it, expect } from 'vitest';
import { STRINGS as ORCA } from '../../../../../orca/worker/strings';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { en, type I18nKey } from '../en';
import { ko } from '../ko';
import { zh } from '../zh';

// English is the source of truth: any key that ships in en.ts must have a
// translation in ko.ts and zh.ts (and vice versa — leftover keys in a
// translation usually mean an obsolete string that the en file already
// dropped). These checks catch drift the moment a contributor adds a string
// to one file but forgets the others.

const enKeys = new Set(Object.keys(en) as I18nKey[]);
const koKeys = new Set(Object.keys(ko));
const zhKeys = new Set(Object.keys(zh));

function diff(a: Set<string>, b: Set<string>): string[] {
  return [...a].filter(k => !b.has(k)).sort();
}

describe('i18n key parity', () => {
  it('ko has every key in en', () => {
    expect(diff(enKeys, koKeys)).toEqual([]);
  });

  it('zh has every key in en', () => {
    expect(diff(enKeys, zhKeys)).toEqual([]);
  });

  it('ko has no extra keys missing from en', () => {
    expect(diff(koKeys, enKeys)).toEqual([]);
  });

  it('zh has no extra keys missing from en', () => {
    expect(diff(zhKeys, enKeys)).toEqual([]);
  });

  it('every value is a non-empty string', () => {
    for (const [lang, dict] of [['en', en], ['ko', ko], ['zh', zh]] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(typeof value, `${lang}/${key} should be string`).toBe('string');
        expect(value.trim().length, `${lang}/${key} should not be blank`).toBeGreaterThan(0);
      }
    }
  });

  // A translation identical to en is usually an English string pasted in and
  // never translated. The ones listed here are meant to stay English: git
  // terms, flags and product names (see .claude/rules/i18n.md), plus a few
  // labels that read better untranslated.
  const sameAsEnAllowed: Record<'ko' | 'zh', readonly I18nKey[]> = {
    ko: [
      'toolbar.history', 'toolbar.pipelines', 'pipelines.menu', 'toolbar.log', 'toolbar.detachedHead',
      'push.title', 'push.forceWithLease', 'push.force', 'push.push', 'pushTag.push', 'push.new', 'push.upstreamTag',
      'sidebar.checkout', 'graph.checkoutCommit', 'graph.cherryPickCommit', 'graph.revertCommit', 'addRemote.url', 'stash.stash', 'graph.sha', 'amend.amend',
      'rebase.title', 'rebase.rootBase', 'rebase.autosquash', 'rebaseTarget.title', 'rebaseTarget.checkout',
      'squash.squash', 'details.commit', 'details.sha', 'details.viewMarkdown',
      'reflog.filterRef', 'reflog.amend', 'checkoutRemote.checkout', 'checkoutCommit.title', 'checkoutCommit.checkout',
      'fastForward.titleNoCheckout', 'fetch.title', 'fetch.fetch', 'pull.title', 'pull.pull',
      'cherryPick.cherryPick', 'revert.revert', 'merge.merge', 'rebaseBranch.rebase', 'reset.resetBtn',
      'stashPop.pop',
      'conflict.op.merge', 'conflict.op.rebase', 'conflict.op.am', 'conflict.op.revert', 'conflict.op.cherryPick', 'conflict.op.squash',
      'flow.init.production', 'flow.init.develop', 'flow.init.staging', 'flow.init.main', 'flow.init.feature', 'flow.init.bugfix', 'flow.init.release', 'flow.init.hotfix', 'flow.init.support',
      'bisect.banner.title', 'bisect.banner.good', 'bisect.banner.bad', 'bisect.banner.skip', 'bisect.banner.reset',
      'userDetails.sourceLocal', 'userDetails.sourceGlobal', 'manageRemotes.fetchPushUrls', 'graph.otherWorktree', 'graph.worktreeState.detached', 'details.staged', 'details.unstaged',
    ],
    zh: [
      'toolbar.history', 'toolbar.pipelines', 'pipelines.menu', 'toolbar.log',
      'push.title', 'push.forceWithLease', 'push.force', 'push.push', 'push.upstreamTag', 'pushTag.push',
      'sidebar.checkout', 'graph.checkoutCommit', 'graph.cherryPickCommit', 'graph.revertCommit', 'fastForward.titleNoCheckout', 'cherryPick.cherryPick', 'addRemote.url', 'stash.stash', 'graph.sha', 'amend.amend', 'graph.amendRef',
      'rebase.title', 'rebase.autosquash', 'rebaseTarget.title', 'rebaseTarget.checkout',
      'squash.squash', 'details.commit', 'details.sha', 'details.viewMarkdown', 'reflog.amend',
      'checkoutRemote.checkout', 'checkoutCommit.title', 'checkoutCommit.checkout', 'checkoutCommit.checkoutRemote',
      'fetch.title', 'fetch.fetch', 'pull.title', 'pull.pull', 'revert.revert', 'merge.merge',
      'rebaseBranch.rebase', 'reset.resetBtn',
      'conflict.op.merge', 'conflict.op.rebase', 'conflict.op.am', 'conflict.op.revert', 'conflict.op.cherryPick', 'conflict.op.squash',
      'flow.finish.step.checkout', 'bisect.banner.title', 'bisect.banner.good', 'bisect.banner.bad', 'bisect.banner.skip', 'bisect.banner.reset',
      'userDetails.sourceLocal', 'userDetails.sourceGlobal', 'manageRemotes.fetchPushUrls', 'stashPop.pop', 'graph.otherWorktree', 'details.staged', 'details.unstaged',
    ],
  };

  it('no translation is left identical to en unless it is meant to stay English', () => {
    for (const [lang, dict] of [['ko', ko], ['zh', zh]] as const) {
      const allowed = new Set(sameAsEnAllowed[lang]);
      const same = [...enKeys].filter(k => dict[k] === en[k]);
      expect(same.filter(k => !allowed.has(k)), `${lang}: untranslated`).toEqual([]);
      // A stale entry would let that key regress to English unnoticed.
      expect([...allowed].filter(k => dict[k] !== en[k]), `${lang}: stale allowlist entries`).toEqual([]);
    }
  });

  it('translations never introduce placeholders the caller does not provide', () => {
    // Translations are allowed to OMIT tokens that don't make grammatical
    // sense in the target language (e.g. zh has no plural so `{plural}` can
    // be dropped). They must NEVER add unknown tokens, since callers only
    // pass the param set the english string declares — an unmatched
    // `{foo}` would leak verbatim into the UI.
    const tokenRe = /\{[a-zA-Z_][a-zA-Z0-9_]*\}/g;
    for (const key of enKeys) {
      const enTokens = new Set(en[key].match(tokenRe) ?? []);
      for (const [lang, dict] of [['ko', ko], ['zh', zh]] as const) {
        const translated = dict[key];
        if (translated === undefined) continue;
        const otherTokens = translated.match(tokenRe) ?? [];
        for (const tok of otherTokens) {
          expect(enTokens, `${lang}/${key} introduces unknown placeholder ${tok}`)
            .toContain(tok);
        }
      }
    }
  });
});

// What a text says is lost, deleted or overwritten is red in every language.
describe('red parts of the texts', () => {
  const red = (text: string) => [...text.matchAll(/<span class="modal-emph modal-emph--danger">([^<]+)<\/span>/g)].map(m => m[1]);

  it('are as many in each translation as in en', () => {
    const differ = [...enKeys].filter(k => [ko, zh].some(dict => red(dict[k]).length !== red(en[k]).length));
    expect(differ).toEqual([]);
  });

  it('leave no text out that says something cannot be undone or is lost', () => {
    // About what was lost before, or the status line next to the buttons,
    // which has one color.
    const allowed: I18nKey[] = ['undo.unsupported', 'undo.hardResetNote', 'cleanUp.keepsCommits', 'cleanUp.losesCommits', 'fetch.tagsReplaced', 'fetch.tagsReplacedOne'];
    const says = /(cannot|can't) be undone|\blost\b|\bOverwrites\b|stash is dropped/;
    expect([...enKeys].filter(k => says.test(en[k]) && red(en[k]).length === 0 && !allowed.includes(k))).toEqual([]);
  });
});

const readJson = (rel: string): Record<string, string> =>
  JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')) as Record<string, string>;

// Korean: git terms stay English, and a translated noun has one word
// (리모트, 레포지토리), so the same thing never reads two ways. Covers the
// extension's Korean strings too, which share the wording.
describe('Korean wording', () => {
  const sources: Array<[string, Record<string, string>]> = [
    ['ko.ts', ko],
    ['package.nls.ko.json', readJson('../../../../../package.nls.ko.json')],
    ['bundle.l10n.ko.json', readJson('../../../../../l10n/bundle.l10n.ko.json')],
    ['orca strings.ts', ORCA.ko],
  ];
  const avoid = /커밋|스테이징|업스트림|푸시|푸쉬|풀하|페치|머지|병합|리베이스|스태시|체크아웃|체리픽|리셋|리버트|워크트리|원격|저장소|작업 트리/;

  it('spells git terms in English and uses one word per noun', () => {
    const found = sources.flatMap(([file, strings]) =>
      Object.entries(strings).filter(([, v]) => avoid.test(v)).map(([k, v]) => `${file} ${k}: ${v}`));
    expect(found).toEqual([]);
  });
});

// English: one spelling per git term: "Cherry-pick" and "Fast-forward"
// hyphenated with a lowercase second word, and "worktree" as one word
// ("working tree" is a different thing and stays).
describe('English wording', () => {
  const sources: Array<[string, Record<string, string>]> = [
    ['en.ts', en],
    ['package.nls.json', readJson('../../../../../package.nls.json')],
    ['bundle.l10n.json', readJson('../../../../../l10n/bundle.l10n.json')],
    ['orca strings.ts', ORCA.en],
  ];
  const avoid = /Cherry-Pick|Fast-Forward|\b[Cc]herry [Pp]ick|\b[Ff]ast [Ff]orward|\b[Ww]ork [Tt]ree/;

  it('spells git terms one way', () => {
    const found = sources.flatMap(([file, strings]) =>
      Object.entries(strings).filter(([, v]) => avoid.test(v)).map(([k, v]) => `${file} ${k}: ${v}`));
    expect(found).toEqual([]);
  });
});
