import { remainingMs } from './track.js';
import type { NowPlaying } from './types.js';

export type PlaybackEvent =
  | { type: 'track_changed'; now: NowPlaying | null; previous: NowPlaying | null }
  | { type: 'state_changed'; now: NowPlaying | null; isPlaying: boolean };

/** Compare two snapshots. Progress drifting is not an event; a seek is not either. */
export function diffPlayback(prev: NowPlaying | null, next: NowPlaying | null): PlaybackEvent[] {
  const events: PlaybackEvent[] = [];
  if ((prev?.trackUri ?? '') !== (next?.trackUri ?? '')) {
    events.push({ type: 'track_changed', now: next, previous: prev });
  }
  const wasPlaying = prev?.isPlaying ?? false;
  const isPlaying = next?.isPlaying ?? false;
  if (wasPlaying !== isPlaying) events.push({ type: 'state_changed', now: next, isPlaying });
  return events;
}

export interface PollPolicy {
  /** Normal cadence while something consumes the data. */
  activeMs: number;
  /** Cadence near the end of a track (managed queue hand-off, quick track change). */
  nearEndMs: number;
  /** Window before the end that counts as "near". */
  nearEndWindowMs: number;
  /** Paused / nothing playing. */
  idleMs: number;
}

export const DEFAULT_POLL: PollPolicy = { activeMs: 3000, nearEndMs: 1000, nearEndWindowMs: 12_000, idleMs: 10_000 };

/** Delay until the next poll. */
export function nextPollDelay(np: NowPlaying | null, now: number, policy: PollPolicy = DEFAULT_POLL): number {
  const left = remainingMs(np, now);
  if (left === Infinity) return policy.idleMs;
  if (left <= policy.nearEndWindowMs) return policy.nearEndMs;
  // Wake up right as the near-end window starts rather than overshooting it.
  return Math.max(policy.nearEndMs, Math.min(policy.activeMs, left - policy.nearEndWindowMs));
}
