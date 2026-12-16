import { describe, it, expect } from 'vitest';
import { assertPlainArg } from '../arg-safety';

const asError = (reason: string) => new Error(reason);

describe('assertPlainArg', () => {
  it('accepts a plain value', () => {
    expect(() => assertPlainArg('main', 'ref', 'op', asError)).not.toThrow();
    expect(() => assertPlainArg('dir/file-name', 'path', 'op', asError)).not.toThrow();
  });

  it('rejects a missing or empty value', () => {
    expect(() => assertPlainArg(undefined, 'ref', 'op', asError)).toThrow('Invalid ref for op');
    expect(() => assertPlainArg('', 'path', 'op', asError)).toThrow('Invalid path for op');
  });

  it('rejects a value git would read as an option', () => {
    expect(() => assertPlainArg('--upload-pack=x', 'ref', 'op', asError)).toThrow("Ref must not start with '-'");
    expect(() => assertPlainArg('-x', 'path', 'op', asError)).toThrow("Path must not start with '-'");
  });

  it('throws the error the caller builds', () => {
    class Custom extends Error {}
    expect(() => assertPlainArg('-x', 'ref', 'op', r => new Custom(r))).toThrow(Custom);
  });
});
