import type { ExtensionMessage } from '../../src/utils/message-bus';
import { buildFileIconTheme } from '../../src/utils/icon-theme';
import type { FileIconTheme } from '../../src/utils/theme-types';

/** What file-icons.mjs builds. */
export interface FileIconPack { manifest: unknown; svgs: Record<string, string> }

type IconMessage = Extract<ExtensionMessage, { type: 'setFileIconTheme' }>;

const themeOf = ({ manifest, svgs }: FileIconPack): FileIconTheme => buildFileIconTheme(
  manifest,
  path => `data:image/svg+xml,${encodeURIComponent(svgs[path])}`,
  { languageByFileName: {}, languageByExtension: {} },
);

/**
 * Puts the file icons into the worker's `setFileIconTheme`, which has none:
 * a megabyte is better read from the plugin's own files than posted to every
 * tab. `deliver` gets the newest message only.
 */
export function fileIconFiller(load: () => Promise<FileIconPack>, deliver: (message: IconMessage) => void): (message: IconMessage) => void {
  let theme: Promise<FileIconTheme | null> | undefined;
  let latest: IconMessage;
  return message => {
    latest = message;
    theme ??= load().then(themeOf).catch((err: unknown) => {
      // The app shows its plain icons. Orca keeps the console's errors.
      console.error('Could not read the file icons', err);
      return null;
    });
    void theme.then(filled => {
      if (latest === message) deliver({ ...message, payload: { ...message.payload, theme: filled } });
    });
  };
}
