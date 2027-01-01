import { describe, it, expect } from 'vitest';
import { elapsed, jobTime, runTime, shownState, STATE_ICONS } from '../pipeline-format';

const AT = '2026-01-01T00:00:00Z';
const now = Date.parse(AT) + 65_000;

describe('elapsed', () => {
  it('gives how long something took, or has been running', () => {
    expect(elapsed({ startedAt: AT, finishedAt: '2026-01-01T00:00:07Z' }, now)).toBe('0:07');
    expect(elapsed({ startedAt: AT, finishedAt: '2026-01-01T01:02:03Z' }, now)).toBe('1:02:03');
    expect(elapsed({ startedAt: AT, finishedAt: null }, now)).toBe('1:05');
  });

  it('is empty before it starts, and never negative when the clocks differ', () => {
    expect(elapsed({ startedAt: null, finishedAt: null }, now)).toBe('');
    expect(elapsed({ startedAt: AT, finishedAt: null }, now - 90_000)).toBe('0:00');
  });
});

describe('runTime', () => {
  it('is empty for a run that waits, or whose end nobody knows', () => {
    const run = { startedAt: AT, finishedAt: null };
    expect(runTime({ ...run, state: 'running' }, now)).toBe('1:05');
    expect(runTime({ ...run, state: 'pending' }, now)).toBe('');
    expect(runTime({ ...run, state: 'passed' }, now)).toBe('');
    expect(runTime({ startedAt: AT, finishedAt: '2026-01-01T00:00:07Z', state: 'passed' }, now)).toBe('0:07');
  });
});

describe('jobTime', () => {
  const at = '2026-01-01T00:00:00Z';
  const now = Date.parse('2026-01-01T00:00:05Z');

  it('is empty for a skipped job and one that waits, not for a quick or a canceled one', () => {
    expect(jobTime({ state: 'canceled', startedAt: at, finishedAt: at }, now)).toBe('');
    expect(jobTime({ state: 'pending', startedAt: at, finishedAt: null }, now)).toBe('');
    expect(jobTime({ state: 'passed', startedAt: at, finishedAt: at }, now)).toBe('0:00');
    expect(jobTime({ state: 'canceled', startedAt: at, finishedAt: '2026-01-01T00:00:03Z' }, now)).toBe('0:03');
  });
});

it('tells a job held up for a runner from one whose turn has not come', () => {
  const pending = { state: 'pending' } as const;
  expect(shownState({ ...pending, queuedAt: '2026-01-01T00:00:00Z' })).toBe('pending');
  expect(shownState({ ...pending, queuedAt: null })).toBe('later');
  // A run waits for no other job.
  expect(shownState(pending)).toBe('pending');
  expect(shownState({ ...pending, onHold: 'manual', queuedAt: null })).toBe('manual');
  expect(shownState({ state: 'passed', queuedAt: null })).toBe('passed');
  expect(shownState({ state: 'failed', allowFailure: true })).toBe('warning');
  expect(shownState({ state: 'failed', allowFailure: false })).toBe('failed');
  expect(STATE_ICONS.pending.color).toBe(STATE_ICONS.running.color);
});
