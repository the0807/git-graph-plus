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
  it('falls back to text-secondary for unknown status', () => {
    expect(statusColor('?')).toBe('var(--text-secondary)');
  });
});

describe('statusLabel', () => {
  it('names each known status and leaves others blank', () => {
    for (const s of ['A', 'M', 'D', 'R', 'C', 'T']) expect(statusLabel(s)).not.toBe('');
    expect(statusLabel('?')).toBe('');
    expect(statusLabel(undefined)).toBe('');
  });
});
