import { describe, it, expect } from 'vitest';
import { flowShortName } from '../flow-name';

describe('flowShortName', () => {
  it('drops the leading prefix of the flow type', () => {
    expect(flowShortName('feature/login', { prefix: 'feature/' })).toBe('login');
    expect(flowShortName('release/1.2', { prefix: 'release/' })).toBe('1.2');
  });

  it('leaves the same text further in alone', () => {
    expect(flowShortName('feature/x-feature/y', { prefix: 'feature/' })).toBe('x-feature/y');
    expect(flowShortName('my-hotfix/1', { prefix: 'hotfix/' })).toBe('my-hotfix/1');
  });

  it('keeps a branch without the prefix, or with an empty prefix, whole', () => {
    expect(flowShortName('login', { prefix: 'feature/' })).toBe('login');
    expect(flowShortName('x', { prefix: '' })).toBe('x');
  });
});
