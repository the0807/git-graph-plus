import { describe, it, expect, afterEach } from 'vitest';
import { runInBackground } from '../background';
import { setLogSink } from '../log';

describe('runInBackground', () => {
  afterEach(() => { setLogSink(null); });

  it('logs a rejection instead of leaving it unhandled', async () => {
    const lines: string[] = [];
    setLogSink(line => lines.push(line));
    runInBackground(Promise.reject(new Error('boom')), 'refresh');
    await new Promise(r => setTimeout(r, 0));
    expect(lines).toEqual(['refresh failed: boom']);
  });

  it('accepts no work (an optional call that did not run)', () => {
    expect(() => runInBackground(undefined, 'refresh')).not.toThrow();
  });
});
