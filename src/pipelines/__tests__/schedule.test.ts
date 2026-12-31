import { describe, expect, it } from 'vitest';
import { nextPollDelay, type ScheduleState } from '../schedule';

const idle: ScheduleState = { now: 100_000, visible: true, away: false, signedIn: true, view: 'graph', active: 'none', pushedAt: null, newRunSeen: false, refused: false, blockedUntil: null };
const delays = (cases: Array<Partial<ScheduleState>>) => cases.map(change => nextPollDelay({ ...idle, ...change }));

describe('nextPollDelay', () => {
  it('looks for the runs of a push for a minute, or until one is there', () => {
    expect(delays([{ pushedAt: 100_000 }, { pushedAt: 41_000 }, { pushedAt: 40_000 }, { pushedAt: 99_000, newRunSeen: true }]))
      .toEqual([5_000, 5_000, 30_000, 30_000]);
  });

  it('follows what runs, others\' runs slowly in the graph', () => {
    expect(delays([{ active: 'mine' }, { active: 'others' }, { active: 'others', view: 'tab' }]))
      .toEqual([10_000, 30_000, 10_000]);
  });

  it('looks now and then with nothing to follow: a tag pushed in a terminal leaves no trace here', () => {
    expect(delays([{}, { view: 'tab' }])).toEqual([30_000, 30_000]);
  });

  it('looks seldom while the user is in another app, unless something runs or was pushed', () => {
    expect(delays([{ away: true }, { away: true, active: 'mine' }, { away: true, active: 'others' }, { away: true, pushedAt: 100_000 }]))
      .toEqual([120_000, 10_000, 30_000, 5_000]);
  });

  it('waits for the user where the forge refused to answer', () => {
    expect(delays([{ refused: true }, { refused: true, active: 'mine' }])).toEqual([null, 10_000]);
  });

  it('asks seldom without a login', () => {
    expect(delays([{ signedIn: false, active: 'mine' }, { signedIn: false, pushedAt: 100_000 }, { signedIn: false, active: 'others' }, { signedIn: false }])).toEqual([150_000, 150_000, 150_000, 300_000]);
  });

  it('stops while out of view, and waits for a rate limit to end', () => {
    expect(delays([{ visible: false, active: 'mine' }, { blockedUntil: 130_000, active: 'mine' }, { blockedUntil: 125_000 }, { blockedUntil: 90_000, active: 'mine' }])).toEqual([null, 30_000, 25_000, 10_000]);
  });
});
