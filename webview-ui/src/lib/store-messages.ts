import type { ExtensionMessage } from './vscode-api';
import { i18n } from './i18n/index.svelte';
import { uiStore } from './stores/ui.svelte';
import { defaultsStore } from './stores/defaults.svelte';
import { graphColorsStore } from './stores/graph-colors.svelte';
import { commitLinkRulesStore } from './stores/commit-link-rules.svelte';
import { avatarStore } from './stores/avatars.svelte';
import { dateFormatStore } from './stores/date-format.svelte';
import { signatureStore } from './stores/signatures.svelte';
import { uiPrefs } from './stores/uiPrefs.svelte';
import { fileIconStore } from './stores/fileIcons.svelte';
import { syntaxStore } from './stores/syntax.svelte';
import { statsStore } from './stores/stats.svelte';
import { branchStore } from './stores/branches.svelte';
import { commitStore } from './stores/commits.svelte';
import { pipelineStore } from './stores/pipelines.svelte';
import { pullRequestStore } from './stores/pull-requests.svelte';

/**
 * Apply a host message that only updates a shared store: settings, themes,
 * avatars, signature statuses, the uncommitted row. Returns false for every
 * other message, which app-messages.svelte.ts handles because it touches the
 * app's own view state.
 */
export function applyStoreMessage(msg: ExtensionMessage): boolean {
  switch (msg.type) {
    case 'setLocale':
      i18n.setLocale(msg.payload.locale);
      if (msg.payload.homeDir) uiStore.homeDir = msg.payload.homeDir;
      return true;
    case 'setDefaults':
      defaultsStore.set(msg.payload);
      return true;
    case 'setTabSize':
      uiStore.tabSize = msg.payload.size;
      return true;
    case 'setGraphStyle':
      uiStore.graphStyle = msg.payload.style;
      return true;
    case 'setAutoLoadHistory':
      uiStore.autoLoadHistory = msg.payload.enabled;
      return true;
    case 'setCommitDetailsDefaultTab':
      uiStore.commitDetailsDefaultTab = msg.payload.tab;
      return true;
    case 'setCommitDetailsLayout':
      uiStore.commitDetailsLayout = msg.payload.layout;
      return true;
    case 'setShowReflogCommits':
      uiStore.showReflogCommits = msg.payload.enabled;
      return true;
    case 'setRenderMarkdownInGraph':
      uiStore.renderMarkdownInGraph = msg.payload.enabled;
      return true;
    case 'setShowCommitBody':
      uiStore.showCommitBody = msg.payload.enabled;
      return true;
    case 'setAnimations':
      uiStore.animations = msg.payload.enabled;
      return true;
    case 'setDoubleClickCheckout':
      uiStore.dblClickCheckoutCommitRow = msg.payload.commitRow;
      uiStore.dblClickCheckoutRefBadge = msg.payload.refBadge;
      return true;
    case 'setShowSignatureStatus':
      uiStore.showSignatureStatus = msg.payload.enabled;
      return true;
    case 'setShowPipelineStatus':
      uiStore.showPipelineStatus = msg.payload.enabled;
      return true;
    case 'setShowPullRequests':
      uiStore.showPullRequests = msg.payload.enabled;
      return true;
    case 'pullRequestsData':
      pullRequestStore.receive(msg.payload);
      return true;
    case 'branchRequests':
      pullRequestStore.receiveFound(msg.payload.branches, msg.payload.requests);
      return true;
    case 'pipelinesData':
      pipelineStore.receive(msg.payload);
      return true;
    case 'commitPipelines':
      pipelineStore.receiveFound(msg.payload.remote, msg.payload.hashes, msg.payload.runs);
      return true;
    case 'pipelinesPolled':
      pipelineStore.polls++;
      return true;
    case 'setAvatarMode':
      avatarStore.setMode(msg.payload.mode);
      return true;
    case 'setDateFormat':
      dateFormatStore.set(msg.payload);
      return true;
    case 'signatureStatuses':
      signatureStore.receive(msg.payload.statuses, msg.payload.requested);
      return true;
    case 'setInteractiveRebaseMode':
      uiStore.interactiveRebaseMode = msg.payload.mode;
      return true;
    case 'setHostFeatures':
      uiStore.canPickFolder = msg.payload.pickFolder;
      uiStore.previewExtensions = msg.payload.previewExtensions;
      return true;
    case 'showFileDiff':
      uiStore.showFileDiff(msg.payload.file);
      return true;
    case 'setGraphColors':
      graphColorsStore.set(msg.payload.colors, msg.payload.roles, msg.payload.lightColors);
      return true;
    case 'setCommitLinkRules':
      commitLinkRulesStore.set(msg.payload.rules);
      return true;
    case 'avatarData':
      avatarStore.receive(msg.payload.email, msg.payload.dataUri, msg.payload.mode);
      return true;
    case 'setTreeSettings':
      uiStore.treeIndent = msg.payload.indent;
      uiStore.treeIndentGuides = msg.payload.renderIndentGuides;
      return true;
    case 'setFileIconTheme':
      fileIconStore.set(msg.payload.theme, msg.payload.kind);
      return true;
    case 'setSyntaxTheme':
      syntaxStore.set(msg.payload.theme, msg.payload.languages);
      return true;
    case 'remoteTags':
      branchStore.remoteTags = msg.payload.remotes;
      return true;
    case 'uncommittedRow':
      commitStore.replaceUncommittedRow(msg.payload.row);
      return true;
    case 'setUiPrefs':
      uiPrefs.hydrate(msg.payload);
      return true;
    // The app shows an error, and other views follow these too.
    case 'operationComplete':
      pipelineStore.settled(msg.payload.operation);
      return false;
    case 'error':
      pipelineStore.settled(msg.payload.source);
      return false;
    case 'repoChanged':
      if (msg.payload.what === 'repo') {
        statsStore.clear();
        pipelineStore.clear();
        pullRequestStore.clear();
        branchStore.outdated = true;
      }
      // The open view reloads itself on this message too.
      return false;
    default:
      return false;
  }
}
