import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GraphSession } from '../session';
import { Sessions, SILENT_MS } from '../sessions';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function setup(...ids: string[]) {
  const sessions = new Sessions();
  const all = ids.map(id => {
    const session = { id, tab: `tab-${id}`, dispose: vi.fn(() => { sessions.remove(id); }) };
    sessions.add(session as unknown as GraphSession);
    return session;
  });
  return { sessions, all };
}

it('ends a tab it has not heard from', () => {
  const { sessions, all: [quiet, busy] } = setup('quiet', 'busy');
  vi.advanceTimersByTime(SILENT_MS - 1_000);
  expect(quiet.dispose).not.toHaveBeenCalled();
  sessions.heard('busy');
  vi.advanceTimersByTime(2_000);
  expect(quiet.dispose).toHaveBeenCalledOnce();
  expect(sessions.get('quiet')).toBeUndefined();
  expect(busy.dispose).not.toHaveBeenCalled();
  vi.advanceTimersByTime(SILENT_MS);
  expect(busy.dispose).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('finds the session of a tab', () => {
  const { sessions, all: [a] } = setup('a', 'b');
  expect(sessions.ofTab('tab-a')).toBe(a);
  expect(sessions.ofTab('tab-c')).toBeUndefined();
});

it('ends every session with the worker', () => {
  const { sessions, all } = setup('a', 'b');
  sessions.dispose();
  for (const session of all) expect(session.dispose).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
