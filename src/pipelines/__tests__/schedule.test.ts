import { describe, expect, it } from 'vitest';
import { nextPollDelay, type ScheduleState } from '../schedule';

const idle: ScheduleState = { now: 100_000, visible: true, signedIn: true, view: 'graph', active: 'none', pushedAt: null, newRunSeen: false, blockedUntil: null };
const delays = (cases: Array<Partial<ScheduleState>>) => cases.map(change => nextPollDelay({ ...idle, ...change }));

describe('nextPollDelay', () => {
  it('looks for the runs of a push for a minute, or until one is there', () => {
    expect(delays([{ pushedAt: 100_000 }, { pushedAt: 41_000 }, { pushedAt: 40_000 }, { pushedAt: 99_000, newRunSeen: true }]))
      .toEqual([5_000, 5_000, null, null]);
  });

  it('follows what runs, others\' runs slowly in the graph', () => {
    expect(delays([{ active: 'mine' }, { active: 'others' }, { active: 'others', view: 'tab' }, { view: 'tab' }]))
      .toEqual([10_000, 60_000, 10_000, null]);
  });

  it('hardly looks for a run that waits for somebody', () => {
    expect(delays([{ active: 'held' }, { active: 'held', view: 'tab' }])).toEqual([300_000, 300_000]);
  });

  it('asks seldom without a login', () => {
    expect(delays([{ signedIn: false, active: 'mine' }, { signedIn: false, pushedAt: 100_000 }, { signedIn: false }])).toEqual([150_000, 150_000, null]);
  });

  it('stops while out of view, and waits for a rate limit to end', () => {
    expect(delays([{ visible: false, active: 'mine' }, { blockedUntil: 130_000, active: 'mine' }, { blockedUntil: 90_000 }])).toEqual([null, 30_000, null]);
  });
});
