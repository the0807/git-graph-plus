import type { LanguageMaps, SyntaxTheme } from '../../../../src/utils/theme-types';

// The user's color theme and language maps sent by the extension (issue #60).
// $state.raw: both are large read-only tables; FileDiffView re-highlights when
// either is replaced.
class SyntaxStore {
  theme = $state.raw<SyntaxTheme | null>(null);
  languages = $state.raw<LanguageMaps | null>(null);

  set(theme: SyntaxTheme | null, languages: LanguageMaps | null): void {
    this.theme = theme;
    this.languages = languages;
  }
}

export const syntaxStore = new SyntaxStore();
