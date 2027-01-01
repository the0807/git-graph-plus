import {
  readAnimations, readAutoLoadHistory, readAvatarMode, readCommitDetailsDefaultTab, readCommitDetailsLayout,
  readDateFormat, readDoubleClickCheckout, readEditorTabSize, readGraphColorSettings, readGraphStyle, readInteractiveRebaseMode,
  readModalDefaults, readRenderMarkdownInGraph, readShowCommitBody, readShowPipelineStatus, readShowPullRequests, readShowReflogCommits, readShowSignatureStatus,
} from '../utils/config';
import { hostActions } from '../host/host-actions';
import type { ExtensionMessage } from '../utils/message-bus';

/** A setting the webview mirrors: the configuration keys it reads and the message carrying its value. */
export interface WebviewSetting {
  keys: readonly string[];
  message: () => ExtensionMessage;
}

/** Not a setting: it depends on the editor and its extensions, so no key changes it. */
export const HOST_FEATURES: WebviewSetting = {
  keys: [],
  message: () => {
    const { pickFolder, preview } = hostActions();
    return { type: 'setHostFeatures', payload: { pickFolder: pickFolder !== null, previewExtensions: preview?.extensions() ?? [] } };
  },
};

/**
 * The settings the panel posts to the webview, both on open and whenever one
 * of their keys changes. Keeping one list means a setting can't be sent on
 * change but forgotten on open (or the other way round). The locale is not
 * here: on open its message also carries homeDir.
 */
export const WEBVIEW_SETTINGS: readonly WebviewSetting[] = [
  { keys: ['gitGraphPlus.defaults'], message: () => ({ type: 'setDefaults', payload: readModalDefaults() }) },
  { keys: ['editor.tabSize'], message: () => ({ type: 'setTabSize', payload: { size: readEditorTabSize() } }) },
  { keys: ['gitGraphPlus.graphColorScheme', 'gitGraphPlus.graphColors'], message: () => ({ type: 'setGraphColors', payload: readGraphColorSettings() }) },
  { keys: ['gitGraphPlus.graphStyle'], message: () => ({ type: 'setGraphStyle', payload: { style: readGraphStyle() } }) },
  { keys: ['gitGraphPlus.autoLoadHistory'], message: () => ({ type: 'setAutoLoadHistory', payload: { enabled: readAutoLoadHistory() } }) },
  { keys: ['gitGraphPlus.commitDetails.defaultTab'], message: () => ({ type: 'setCommitDetailsDefaultTab', payload: { tab: readCommitDetailsDefaultTab() } }) },
  { keys: ['gitGraphPlus.commitDetails.layout'], message: () => ({ type: 'setCommitDetailsLayout', payload: { layout: readCommitDetailsLayout() } }) },
  { keys: ['gitGraphPlus.showReflogCommits'], message: () => ({ type: 'setShowReflogCommits', payload: { enabled: readShowReflogCommits() } }) },
  // Signature icons are fetched lazily by the webview, so a change needs no log reload.
  { keys: ['gitGraphPlus.showSignatureStatus'], message: () => ({ type: 'setShowSignatureStatus', payload: { enabled: readShowSignatureStatus() } }) },
  { keys: ['gitGraphPlus.showPipelineStatus'], message: () => ({ type: 'setShowPipelineStatus', payload: { enabled: readShowPipelineStatus() } }) },
  { keys: ['gitGraphPlus.showPullRequests'], message: () => ({ type: 'setShowPullRequests', payload: { enabled: readShowPullRequests() } }) },
  { keys: ['gitGraphPlus.renderMarkdownInGraph'], message: () => ({ type: 'setRenderMarkdownInGraph', payload: { enabled: readRenderMarkdownInGraph() } }) },
  { keys: ['gitGraphPlus.showCommitBody'], message: () => ({ type: 'setShowCommitBody', payload: { enabled: readShowCommitBody() } }) },
  { keys: ['gitGraphPlus.animations'], message: () => ({ type: 'setAnimations', payload: { enabled: readAnimations() } }) },
  { keys: ['gitGraphPlus.doubleClickCheckout'], message: () => ({ type: 'setDoubleClickCheckout', payload: readDoubleClickCheckout() }) },
  { keys: ['gitGraphPlus.avatars'], message: () => ({ type: 'setAvatarMode', payload: { mode: readAvatarMode() } }) },
  {
    keys: ['gitGraphPlus.dateType', 'gitGraphPlus.dateSource', 'gitGraphPlus.dateFormatPattern', 'gitGraphPlus.dateLocale'],
    message: () => ({ type: 'setDateFormat', payload: readDateFormat() }),
  },
  HOST_FEATURES,
  { keys: ['gitGraphPlus.interactiveRebase.mode'], message: () => ({ type: 'setInteractiveRebaseMode', payload: { mode: readInteractiveRebaseMode() } }) },
];

/** The settings among `WEBVIEW_SETTINGS` that a configuration change touches. */
export function changedWebviewSettings(affects: (key: string) => boolean): WebviewSetting[] {
  return WEBVIEW_SETTINGS.filter(s => s.keys.some(affects));
}
