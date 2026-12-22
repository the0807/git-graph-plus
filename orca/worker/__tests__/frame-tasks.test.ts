import { describe, it, expect, vi } from 'vitest';
import { FrameTasks } from '../frame-tasks';

const copy = (text: string) => ({ kind: 'copy' as const, text });

describe('FrameTasks', () => {
  it('matches answers to tasks in any order, each once', async () => {
    const send = vi.fn();
    const tasks = new FrameTasks(send);
    const first = tasks.run(copy('a'));
    const second = tasks.run(copy('b'));
    const [a, b] = send.mock.calls.map(([message]) => (message as { id: number }).id);
    tasks.answer(b, 'second');
    tasks.answer(b, 'again');
    tasks.answer(a, 'first');
    expect(await Promise.all([first, second])).toEqual(['first', 'second']);
  });

  it('cancels what is open, and anything later, when the tab goes away', async () => {
    const send = vi.fn();
    const tasks = new FrameTasks(send);
    const open = tasks.run(copy('a'));
    tasks.dispose();
    expect(await open).toBeNull();
    expect(await tasks.run(copy('b'))).toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
