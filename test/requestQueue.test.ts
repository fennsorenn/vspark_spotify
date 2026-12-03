import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, normalizeRules, RequestQueue, shouldHandOff, type QueueRules } from '../src/core/requestQueue.js';
import { track } from './fixtures.js';

const rules = (over: Partial<QueueRules> = {}): QueueRules => ({ ...DEFAULT_RULES, ...over });

describe('RequestQueue rules', () => {
  it('limits pending requests per user (case-insensitive)', () => {
    const q = new RequestQueue();
    expect(q.add(track('a'), 'Ada', rules({ maxPerUser: 1 }), 0).ok).toBe(true);
    expect(q.add(track('b'), 'ada', rules({ maxPerUser: 1 }), 0)).toEqual({ ok: false, reason: 'user_limit' });
    expect(q.add(track('b'), 'Bob', rules({ maxPerUser: 1 }), 0).ok).toBe(true);
  });
  it('rejects too long, explicit, blocked and duplicate tracks', () => {
    const q = new RequestQueue();
    expect(q.add(track('a', { duration_ms: 700_000 }), 'u', rules({ maxLengthSec: 600 }), 0)).toMatchObject({ reason: 'too_long' });
    expect(q.add(track('a', { explicit: true }), 'u', rules({ blockExplicit: true }), 0)).toMatchObject({ reason: 'explicit' });
    expect(q.add(track('a'), 'u', rules({ blocklist: ['artist'] }), 0)).toMatchObject({ reason: 'blocked' });
    expect(q.add(track('a'), 'u', rules({ blocklist: [track('a').uri] }), 0)).toMatchObject({ reason: 'blocked' });
    expect(q.add(track('a'), 'u', rules(), 0, track('a').uri)).toMatchObject({ reason: 'duplicate' });
    expect(q.add(track('a'), 'u', rules(), 0).ok).toBe(true);
    expect(q.add(track('a'), 'v', rules(), 0)).toMatchObject({ reason: 'duplicate' });
  });
  it('caps the queue length', () => {
    const q = new RequestQueue();
    q.add(track('a'), 'u1', rules({ maxQueueLength: 1 }), 0);
    expect(q.add(track('b'), 'u2', rules({ maxQueueLength: 1 }), 0)).toMatchObject({ reason: 'queue_full' });
  });
  it('normalizes rules from settings (comma list blocklist)', () => {
    expect(normalizeRules({ blocklist: 'a, b\nc', maxPerUser: -1 })).toMatchObject({ blocklist: ['a', 'b', 'c'], maxPerUser: DEFAULT_RULES.maxPerUser });
  });
});

describe('RequestQueue removal', () => {
  it('!wrongsong removes only the caller\'s last removable request', () => {
    const q = new RequestQueue();
    q.add(track('a'), 'Ada', rules(), 0);
    q.add(track('b'), 'Bob', rules(), 0);
    q.add(track('c'), 'Ada', rules(), 0);
    expect(q.removeLastOf('ADA')?.title).toBe('Song c');
    expect(q.pending().map((e) => e.title)).toEqual(['Song a', 'Song b']);
    expect(q.removeLastOf('nobody')).toBeUndefined();
  });
  it('cannot remove a request already handed off to Spotify', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'Ada', rules(), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 1);
    expect(q.removeLastOf('Ada')).toBeUndefined();
    expect(q.removePosition(1)).toBeUndefined();
  });
  it('removes by position and reorders', () => {
    const q = new RequestQueue();
    q.add(track('a'), 'u1', rules(), 0);
    q.add(track('b'), 'u2', rules(), 0);
    q.add(track('c'), 'u3', rules(), 0);
    const c = q.pending()[2]!;
    expect(q.move(c.id, 1)).toBe(true);
    expect(q.pending().map((e) => e.title)).toEqual(['Song c', 'Song a', 'Song b']);
    expect(q.removePosition(2)?.title).toBe('Song a');
    expect(q.clear()).toBe(2);
  });
});

describe('hand-off', () => {
  it('hands off one request near the end and drops it when it starts', () => {
    const changes: number[] = [];
    const q = new RequestQueue([], (items) => changes.push(items.length));
    q.add(track('a'), 'u1', rules(), 0);
    q.add(track('b'), 'u2', rules(), 0);
    expect(shouldHandOff(20_000, 8000, q)).toBeUndefined();
    const next = shouldHandOff(5000, 8000, q)!;
    expect(next.title).toBe('Song a');
    q.markHandedOff(next.id, 10);
    expect(shouldHandOff(1000, 8000, q)).toBeUndefined(); // only one at a time
    expect(q.onTrackStarted(next.trackUri, 20)?.requestedBy).toBe('u1');
    expect(shouldHandOff(1000, 8000, q)?.title).toBe('Song b');
    expect(changes.length).toBeGreaterThan(0);
  });
  it('drops a stale handed-off request that never played', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'u1', rules(), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 0);
    q.onTrackStarted('spotify:track:other', 31 * 60_000);
    expect(q.list()).toHaveLength(0);
  });
});
