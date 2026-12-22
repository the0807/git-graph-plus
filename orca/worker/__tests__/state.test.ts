import { describe, it, expect } from 'vitest';
import { loadMemento } from '../state';
import { fakeOrca } from './fake-orca';

describe('loadMemento', () => {
  it('reads stored values synchronously, and stores new ones', async () => {
    const { api, storage } = fakeOrca([], { 'state.a': { x: 1 }, language: 'ko' });
    const memento = await loadMemento(api.storage);
    expect(memento.get('a')).toEqual({ x: 1 });
    expect(memento.get('missing', 'default')).toBe('default');
    expect(memento.keys()).toEqual(['a']);
    await memento.update('b', [2]);
    expect(memento.get('b')).toEqual([2]);
    expect(storage.get('state.b')).toEqual([2]);
    await memento.update('a', undefined);
    expect(memento.get('a')).toBeUndefined();
    expect(storage.has('state.a')).toBe(false);
  });
});
