import { describe, it, expect } from 'vitest';
import { literalPaths } from '../pathspec';

describe('literalPaths', () => {
  it('marks each path literal, so glob characters match only themselves', () => {
    expect(literalPaths(['[ab].txt', 'src/a*.ts'])).toEqual([':(literal)[ab].txt', ':(literal)src/a*.ts']);
  });
});
