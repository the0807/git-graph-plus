import { describe, it, expect } from 'vitest';
import { filterBranchesByName } from '../branch-menu';

const branches = [{ name: 'main' }, { name: 'feature/Login' }, { name: 'feature/logout' }];

describe('filterBranchesByName', () => {
  it('matches part of the name, ignoring case and surrounding spaces', () => {
    expect(filterBranchesByName(branches, ' LOG ').map(b => b.name)).toEqual(['feature/Login', 'feature/logout']);
  });

  it('keeps every branch for an empty query', () => {
    expect(filterBranchesByName(branches, '  ')).toEqual(branches);
  });
});
