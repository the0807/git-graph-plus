// The slice of Orca's worker API the plugin uses. `orca plugin types` writes
// the full typings (`orca/worker`), but only on a machine with Orca installed.

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface StorageApi {
  /** Null when the key is absent. */
  get(key: string): Promise<JsonValue | null>;
  set(key: string, value: JsonValue): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface SettingsApi {
  /** Every declared setting, with its default while the person has not set it. */
  get(): Promise<Record<string, JsonValue>>;
  set(key: string, value: JsonValue): Promise<void>;
  onDidChange(listener: (change: { key: string }) => unknown): unknown;
}

export interface OrcaWorkspace {
  id: string;
  path: string;
  /** `local`, `ssh:<id>` or `runtime:<id>`; null for a folder on this machine
   *  that records none. */
  hostId: string | null;
}

export interface WorkspaceList {
  workspaces: OrcaWorkspace[];
  /** There were more than Orca lists. */
  truncated?: boolean;
  /** The WSL hosts whose workspaces are missing (host API 1.11). */
  skippedHosts?: { hostId: string }[];
}

export interface HostMethods {
  'workspace.readContext': { params: undefined; result: { workspaceId?: string } | null };
  'workspace.list': { params: undefined; result: WorkspaceList };
  'editor.open': { params: { workspaceId: string; path: string }; result: { opened: true } };
  'workspace.open': { params: { workspaceId: string }; result: unknown };
  'commands.run': { params: { action: 'sidebar.sourceControl.toggle' }; result: { ran: true } };
}

export interface PanelRequestContext {
  /** `id` stays the same while the tab stays open. */
  panel: { id: string };
}

export interface OrcaWorkerApi {
  /** The version of the host API. */
  readonly api: { minor: number };
  readonly commands: { register(id: string, handler: () => unknown): unknown };
  readonly host: {
    call<K extends keyof HostMethods>(
      method: K, ...params: HostMethods[K]['params'] extends undefined ? [] : [HostMethods[K]['params']]
    ): Promise<HostMethods[K]['result']>;
  };
  readonly panels: {
    handle(name: string, handler: (input: unknown, context: PanelRequestContext) => unknown): unknown;
    /** Fire and forget; see channel.ts for the limits. */
    post(event: string, payload: unknown, options?: { panel?: string }): void;
  };
  readonly storage: StorageApi;
  readonly settings: SettingsApi;
  log(message: string): void;
}
