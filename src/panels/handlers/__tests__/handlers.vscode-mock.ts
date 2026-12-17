import { vi } from 'vitest';

// The vscode API the handlers touch, shared by the handler test files. A test
// file mocks vscode with it:
//   vi.mock('vscode', async () => (await import('./handlers.vscode-mock')).vscodeMock);
// It imports nothing that imports vscode, so the mock factory can load it.
export const V = {
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  showSaveDialog: vi.fn(async (): Promise<unknown> => undefined),
  showOpenDialog: vi.fn(async (): Promise<unknown> => undefined),
  executeCommand: vi.fn(async () => undefined),
  writeText: vi.fn(async () => undefined),
  writeFile: vi.fn(async () => undefined),
};

export const vscodeMock = {
  window: {
    showInformationMessage: V.showInformationMessage,
    showWarningMessage: V.showWarningMessage,
    showErrorMessage: V.showErrorMessage,
    showSaveDialog: V.showSaveDialog,
    showOpenDialog: V.showOpenDialog,
  },
  commands: { executeCommand: V.executeCommand },
  env: { clipboard: { writeText: V.writeText } },
  workspace: { fs: { writeFile: V.writeFile } },
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  l10n: { t: (id: string) => id },
};
