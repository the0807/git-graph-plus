import { isHttpUrl } from '../../utils/http-url';
import * as vscode from 'vscode';
import { t } from '../../utils/l10n';
import { logWarning } from '../../utils/log';
import { openWebUrl } from '../../utils/open-url';
import type { MessageHandlers } from './context';

/** Editor and VS Code integration: settings, user identity, clipboard, notifications. */
export const appHandlers = {
  openScmView: async (ctx, message) => {
    await vscode.commands.executeCommand('workbench.view.scm');
    // When opened alongside the amend modal, return focus to the webview
    // so the modal stays keyboard-interactive (Escape to close, typing in
    // the message). Without this, focus stays in the SCM view.
    if (message.payload?.returnFocus) {
      ctx.panel.reveal(ctx.panel.viewColumn, false);
    }
  },

  openExternalUrl: async (_ctx, message) => {
    const url = message.payload?.url;
    if (typeof url === 'string' && isHttpUrl(url)) {
      await openWebUrl(url);
    }
  },

  openExtensionSettings: async () => {
    // Opens VS Code Settings pre-filtered to this extension's settings.
    await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:the0807.git-graph-plus');
  },

  getUserDetails: async (ctx, message) => {
    const details = await ctx.gitService.getUserDetails().catch((err: unknown) => {
      logWarning('reading the user details failed', err);
      return null;
    });
    ctx.post({ type: 'userDetailsData', payload: { requestId: message.payload.requestId, details } });
  },

  setUserDetails: async (ctx, message) => {
    const { scope, name, email } = message.payload;
    await ctx.gitService.setUserIdentity(scope, name, email);
    ctx.postOperationComplete('setUserDetails');
    void vscode.window.showInformationMessage(t(scope === 'global' ? 'userDetailsSavedGlobal' : 'userDetailsSavedLocal'));
  },

  removeUserDetails: async (ctx, message) => {
    const { scope } = message.payload;
    await ctx.gitService.unsetUserIdentity(scope);
    ctx.postOperationComplete('removeUserDetails');
    void vscode.window.showInformationMessage(t(scope === 'global' ? 'userDetailsRemovedGlobal' : 'userDetailsRemovedLocal'));
  },

  copyToClipboard: async (ctx, message) => {
    await vscode.env.clipboard.writeText(message.payload.text);
    ctx.postOperationComplete('copied');
  },

  showNotification: (_ctx, message) => {
    void vscode.window.showInformationMessage(message.payload.message);
  },
} satisfies MessageHandlers;
