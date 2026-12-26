import { logHandlers } from './log';
import { historyHandlers } from './history';
import { detailsHandlers } from './details';
import { branchesHandlers } from './branches';
import { rebaseHandlers } from './rebase';
import { remotesHandlers } from './remotes';
import { workspaceHandlers } from './workspace';
import { appHandlers } from './app';
import { pipelinesHandlers } from './pipelines';
import type { MessageHandlers } from './context';

export type { PanelContext, MessageHandlers } from './context';

/**
 * Every webview message MainPanel handles, by type. `Required` makes a
 * message added to the protocol without a handler a compile error.
 */
export const MESSAGE_HANDLERS = {
  ...logHandlers,
  ...historyHandlers,
  ...detailsHandlers,
  ...branchesHandlers,
  ...rebaseHandlers,
  ...remotesHandlers,
  ...workspaceHandlers,
  ...appHandlers,
  ...pipelinesHandlers,
} satisfies Required<MessageHandlers>;
