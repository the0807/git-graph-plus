import { describe, it, expect } from 'vitest';
import { fileStatus } from '../file-status';

describe('fileStatus', () => {
  it('takes the letters git writes, and any other as modified', () => {
    expect([...'AMDRCTUN'].map(fileStatus).join('')).toBe('AMDRCTUN');
    expect(['X', '', 'toString'].map(fileStatus)).toEqual(['M', 'M', 'M']);
  });
});
