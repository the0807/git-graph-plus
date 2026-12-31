import { describe, it, expect } from 'vitest';
import { statusColor, statusLabel } from '../file-status';

describe('statusColor', () => {
  it('maps each status to a gitDecoration theme token', () => {
    expect(statusColor('A')).toContain('--vscode-gitDecoration-addedResourceForeground');
    expect(statusColor('M')).toContain('--vscode-gitDecoration-modifiedResourceForeground');
    expect(statusColor('D')).toContain('--vscode-gitDecoration-deletedResourceForeground');
    expect(statusColor('R')).toContain('--vscode-gitDecoration-renamedResourceForeground');
  });
  it('colours a copy and a changed type exactly like a modification', () => {
    expect([statusColor('C'), statusColor('T')]).toEqual([statusColor('M'), statusColor('M')]);
  });
  it('leaves a repository inside this one without a color of its own', () => {
    expect(statusColor('N')).toBe('var(--text-secondary)');
  });
});

describe('statusLabel', () => {
  it('names each status but that of a repository inside this one', () => {
    for (const s of ['A', 'M', 'D', 'R', 'C', 'T', 'U'] as const) expect(statusLabel(s)).not.toBe('');
    expect(statusLabel('N')).toBe('');
  });
});
