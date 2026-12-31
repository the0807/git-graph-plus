import { vi, beforeEach, afterAll, type Mock } from 'vitest';
import * as path from 'path';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { MESSAGE_HANDLERS, type PanelContext } from '..';
import { localRepoHost } from '../../../git/local-repo-host';
import { ConflictView } from '../../conflict-view';
import { createPanelSequences } from '../../panel-sequences';
import { resolveRepoRelativePath, assertSafeArgPath } from '../../../utils/path-validation';
import { initL10n } from '../../../utils/l10n';
import type { ExtensionMessage, WebviewMessage } from '../../../utils/message-bus';

// The handlers' own logic (routing between git calls, stash-around-fast-forward,
// stale-response guards, path checks, toasts) is tested against a fake
// PanelContext. Wiring through MainPanel is covered by MainPanel.test.ts.
// A test file mocks vscode with handlers.vscode-mock.ts before importing this.

initL10n(path.resolve(__dirname, '../../../..'));

export const REPO = mkdtempSync(path.join(tmpdir(), 'ggp-handlers-'));
// Each test file loads this module afresh, so each removes its own folder.
afterAll(() => { rmSync(REPO, { recursive: true, force: true }); });

function makeCtx() {
  const calls: Record<string, Mock> = {};
  // Any GitService method is a mock resolving to undefined unless a test sets it.
  const git = new Proxy(calls, {
    get: (target, key: string) => key === 'repoHost' ? localRepoHost : (target[key] ??= vi.fn(async () => undefined)),
  });
  const posted: ExtensionMessage[] = [];
  const ctx = {
    gitService: git,
    repoPath: REPO,
    post: vi.fn((m: ExtensionMessage) => { posted.push(m); }),
    postOperationComplete: vi.fn(),
    postShowModal: vi.fn(),
    graph: { showCheckout: vi.fn() },
    refreshAll: vi.fn(async () => {}),
    onPushed: vi.fn(),
    pipelines: { onRefs: vi.fn(), onGraphShown: vi.fn(), setInView: vi.fn(), onWebviewReady: vi.fn(), load: vi.fn(), reconnect: vi.fn(), jobs: vi.fn(), attempts: vi.fn(), log: vi.fn(), rerun: vi.fn(), cancel: vi.fn(), changeJob: vi.fn(), missing: null as PanelContext['pipelines']['missing'] },
    remoteTags: { onRefs: vi.fn(), onWebviewReady: vi.fn(), expectChange: vi.fn(), lookNow: vi.fn() },
    worktreeChanges: { setInView: vi.fn(), onWorktrees: vi.fn(async () => {}), onViewed: vi.fn(), place: vi.fn(), placeOf: vi.fn(async (_branch: string): Promise<Awaited<ReturnType<PanelContext['worktreeChanges']['placeOf']>>> => null) },
    maybeWriteCommitGraph: vi.fn(),
    postLfsData: vi.fn(async () => {}),
    makeBranchColorResolver: () => () => undefined,
    abbrev: vi.fn(async (ref: string) => ref.slice(0, 7)),
    resolveRepoRelativePath: (rel: unknown, op: string) => resolveRepoRelativePath(REPO, rel, op),
    assertSafeArgPath: (p: unknown, op: string) => assertSafeArgPath(p, op),
    sequences: createPanelSequences(),
  };
  const conflicts = new ConflictView(ctx as unknown as ConstructorParameters<typeof ConflictView>[0]);
  Object.assign(ctx, { conflicts });
  return { conflicts, ctx: ctx as unknown as PanelContext, ctxMocks: ctx, git: calls, gitProxy: git, posted };
}

export type HandlerHarness = ReturnType<typeof makeCtx>;

/**
 * A fresh fake PanelContext for every test. `h` keeps its identity and is
 * refilled before each test; `send` dispatches a message to its handler and
 * `gitReturns` makes the next calls to a GitService method resolve with values.
 */
export function useHandlerHarness() {
  const h = {} as HandlerHarness;
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(h, makeCtx());
  });
  function send(message: WebviewMessage): Promise<void> {
    const handler = MESSAGE_HANDLERS[message.type] as (ctx: PanelContext, m: WebviewMessage) => Promise<void> | void;
    return Promise.resolve(handler(h.ctx, message));
  }
  function gitReturns(method: string, ...values: unknown[]) {
    const fn = (h.gitProxy as Record<string, Mock>)[method];
    for (const v of values) fn.mockResolvedValueOnce(v);
    return fn;
  }
  return { h, send, gitReturns };
}
