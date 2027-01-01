// What the graph tab and the worker send each other. Both sides import this
// file, so it uses neither DOM nor Node APIs.

/** One piece of a JSON message. Orca limits a request to 64 KiB and a post to
 *  256 KiB, and drops a post over a limit without telling anyone. */
export type Chunk = {
  session: string;
  /** Counts messages from 1 in each session and direction. */
  seq: number;
  index: number;
  total: number;
  /** The joined parts are base64 of the gzipped JSON. */
  gzip: boolean;
  part: string;
};

/** Three bytes a character at worst (Korean), which keeps a request under 64 KiB. */
export const REQUEST_CHUNK_CHARS = 20_000;

/** Orca's theme, as the tab sees it. */
export type Theme = 'light' | 'dark';

/** What a view file, which the tab is opened for, names. */
export type View = {
  repo: string;
  /** The folder open in Orca: `repo`, a folder in it, or one around it. */
  folder: string;
  /** Orca's id of the server they are on (`ssh:<id>`); none for this computer. */
  host?: string;
};

/** Throws when the text is not a view file's. */
export function parseViewFile(text: string): View {
  const { repo, folder = repo, host } = JSON.parse(text) as Partial<Record<keyof View, unknown>>;
  if (typeof repo !== 'string' || typeof folder !== 'string' || (host !== undefined && typeof host !== 'string')) throw new Error('Not a Git Graph+ view file');
  return { repo, folder, ...(host !== undefined && { host }) };
}

export type OpenRequest = View & {
  /** Made by the tab: the worker's first messages can overtake its answer. */
  session: string;
  language: string;
  theme: Theme;
  /** The tab was open before and lost its session: refresh everything, in the
   *  repository it showed (the dropdown may have left `repo` for a submodule)
   *  and with the filters of the last `getLog` it sent there. */
  resume?: { getLog: unknown; repo: string };
};
export type PingRequest = { session: string };
export type PingReply =
  /** `seq`: the last message posted whole. Orca may have dropped it. */
  | { status: 'alive'; seq: number }
  /** The worker restarted, or the session ended: a request was lost, or the
   *  tab was silent for long. */
  | { status: 'unknown' };

/** Tab to worker (`plugin.request`). */
export type Requests = {
  'gg.open': { input: OpenRequest; output: null };
  'gg.send': { input: Chunk; output: null };
  'gg.theme': { input: { session: string; theme: Theme }; output: null };
  /** The tab or panel came into view or left it; a new session is in view. */
  'gg.visible': { input: { session: string; visible: boolean }; output: null };
  'gg.ping': { input: PingRequest; output: PingReply };
  /** The id of the workspace in view, which Orca doesn't always tell the panel. */
  'gg.sidebar.workspace': { input: null; output: string | null };
  /** Opens the sidebar panel's session, for the workspace in view. */
  'gg.sidebar.open': { input: { session: string; workspaceId: string | null; language: string }; output: null };
  /** Open or close a folding row, or the whole section (`id` null). */
  'gg.sidebar.toggle': { input: SidebarTarget & { open: boolean }; output: null };
  /** Run a command of the menus, on a row or on none (a section's buttons).
   *  Answers once it has started: it may ask the user something. */
  'gg.sidebar.run': { input: SidebarTarget & { command: string }; output: null };
  /** What a click on the row does. */
  'gg.sidebar.click': { input: SidebarTarget & { id: string }; output: null };
  /** How the user said to reach the server of the workspace in view (an ssh
   *  alias, or a command for a paired one); null to say it again. Answers with
   *  why it can't be used, else the panel opens again. */
  'gg.sidebar.server': { input: { session: string; choice: string | null }; output: ServerProblem | null };
  /** Null when the user cancelled. */
  'gg.answer': { input: { session: string; id: number; answer: string | null }; output: null };
};

/** Sent among the app's messages: the worker is done with the action the tab
 *  sent as its message `seq`. An action still open when the session ends has
 *  an unknown result. */
export type DoneMessage = { type: 'gg.done'; seq: number };

export type NotifyLevel = 'info' | 'warning' | 'error';

/** What the worker can't do itself: only the tab can ask the user, and Orca
 *  lets only the tab copy, open links and save, right after a click. */
export type FrameTask =
  /** Nothing but the answer: a closed tab gives none. */
  | { kind: 'present' }
  | { kind: 'ask'; level: NotifyLevel; message: string; detail?: string; modal: boolean; buttons: string[] }
  | { kind: 'copy'; text: string }
  | { kind: 'openExternal'; url: string }
  | { kind: 'saveAs'; name: string; mimeType: string; base64: string };

/** Sent among the app's messages, so a large one is cut into chunks too. The
 *  tab answers with `gg.answer`. */
export type TaskMessage = { type: 'gg.task'; id: number; task: FrameTask };

/** Worker to tab (`panels.post`). */
export type Events = {
  /** Small messages share a post. */
  'gg.msg': { chunks: Chunk[] };
  'gg.notify': { session: string; level: NotifyLevel; message: string };
};

export const SIDEBAR_VIEWS = ['branches', 'remotes', 'tags', 'stashes', 'worktrees'] as const;
export type SidebarView = typeof SIDEBAR_VIEWS[number];

type SidebarTarget = { session: string; view: SidebarView; id: string | null };

export type SidebarRow = {
  /** Names the item, not its place: `branch:feat/x`, `stash:<hash>`. */
  id: string;
  depth: number;
  label: string;
  description?: string;
  tooltip?: string;
  /** A codicon's name. */
  icon?: string;
  /** VS Code's `viewItem`, which decides the menu. */
  context?: string;
  /** Undefined when there is nothing to open. */
  open?: boolean;
  hasCommand: boolean;
};

/** Why a server can't be used. */
export type ServerProblem = {
  message: string;
  /** What `ssh` said. */
  detail: string;
  /** What the user can run in a terminal about it. */
  command?: string;
};

/** The server of an SSH workspace: the ones to pick from, or the one picked. */
type SshServer = { kind: 'ssh'; aliases: string[]; suggested: string | null; chosen: string | null };

/** A paired Orca server. `command`: what the user gave to open a shell there.
 *  `name`: what Orca calls it. */
type PairedServer = { kind: 'paired'; command: string | null; name?: string };

export type ServerState = (SshServer | PairedServer) & { problem?: ServerProblem };

/** The sidebar session's messages, sent as the graph tab's are. */
export type SidebarMessage =
  /** `host`: the machine `repo` is on, as two can have the same path.
   *  `message`: why no repository is shown. `server`: of a workspace on one;
   *  without `repo` and `message` it has to be picked, or can't be used. */
  | { type: 'sidebar.state'; repo: string | null; host?: string; message?: string; server?: ServerState; hasUpstream: boolean; collapsed: SidebarView[]; animations: boolean }
  /** `reveal`: the row to scroll to. */
  | { type: 'sidebar.rows'; view: SidebarView; rows: SidebarRow[]; reveal?: string };

export function splitText(text: string, size: number): string[] {
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  return parts.length ? parts : [''];
}

/**
 * Puts one session's chunks back together. They are sent in order, so one
 * that is not the next means another was lost: `onGap` is called once and
 * everything after is dropped, since a later message can depend on it.
 */
export class ChunkAssembler {
  private seq = 1;
  private parts: string[] = [];
  private broken = false;

  constructor(private readonly onGap: () => void) {}

  /** The last message that arrived whole. */
  get received(): number {
    return this.seq - 1;
  }

  /** The whole text once its last chunk is in, else null. */
  add(chunk: Chunk): { text: string; gzip: boolean } | null {
    if (this.broken) return null;
    if (chunk.seq !== this.seq || chunk.index !== this.parts.length) {
      this.broken = true;
      this.parts = [];
      this.onGap();
      return null;
    }
    this.parts.push(chunk.part);
    if (this.parts.length < chunk.total) return null;
    const text = this.parts.join('');
    this.seq++;
    this.parts = [];
    return { text, gzip: chunk.gzip };
  }
}
