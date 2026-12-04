import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, normalizeRules, RequestQueue, type QueueRules } from '../src/core/requestQueue.js';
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
  it('cancels (not removes) a request already handed off to Spotify', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'Ada', rules(), 0);
    q.add(track('b'), 'Bob', rules(), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 1);
    expect(q.upcoming().map((e) => e.title)).toEqual(['Song a', 'Song b']);
    expect(q.removeLastOf('Ada', 5)?.title).toBe('Song a');
    expect(q.list()[0]).toMatchObject({ title: 'Song a', cancelledAt: 5 });
    expect(q.upcoming().map((e) => e.title)).toEqual(['Song b']);
    expect(q.removeLastOf('Ada')).toBeUndefined(); // already cancelled
    expect(q.cancelledIsNext()).toBe(true);
    expect(q.nextToHandOff()?.title).toBe('Song b'); // replacement goes over right away
  });
  it('counts the locked-in request for the per-user limit', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'Ada', rules({ maxPerUser: 1 }), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 1);
    expect(q.add(track('b'), 'Ada', rules({ maxPerUser: 1 }), 0)).toEqual({ ok: false, reason: 'user_limit' });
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
    q.markHandedOff(q.pending()[0]!.id, 1);
    expect(q.clear(9)).toBe(2); // the locked-in one is cancelled, the waiting one removed
    expect(q.list()).toEqual([expect.objectContaining({ title: 'Song c', cancelledAt: 9 })]);
  });
});

describe('hand-off', () => {
  it('keeps exactly one request handed off ahead and drops it when it starts', () => {
    const q = new RequestQueue();
    q.add(track('a'), 'u1', rules(), 0);
    q.add(track('b'), 'u2', rules(), 0);
    const first = q.nextToHandOff()!;
    expect(first.title).toBe('Song a');
    q.markHandedOff(first.id, 10, 1000);
    expect(q.nextToHandOff()).toBeUndefined(); // only one at a time
    expect(q.onTrackChanged('spotify:track:other')).toBeUndefined();
    expect(q.onTrackChanged(first.trackUri)).toMatchObject({ entry: { requestedBy: 'u1' }, cancelled: false });
    expect(q.nextToHandOff()?.title).toBe('Song b');
  });
  it('reports a cancelled request as it comes up, and drops entries Spotify skipped past', () => {
    const q = new RequestQueue();
    for (const id of ['a', 'b', 'c']) q.add(track(id), `u${id}`, rules(), 0);
    const [a, b, c] = q.pending();
    q.markHandedOff(a!.id, 1);
    q.removeId(a!.id, 2); // cancelled → b goes over
    q.markHandedOff(b!.id, 3);
    q.removeId(b!.id, 4); // cancelled → c goes over
    q.markHandedOff(c!.id, 5);
    expect(q.handedOff().map((e) => e.title)).toEqual(['Song a', 'Song b', 'Song c']);
    // a was removed in the Spotify app; b comes up first.
    expect(q.onTrackChanged(b!.trackUri)).toMatchObject({ cancelled: true });
    expect(q.handedOff().map((e) => e.title)).toEqual(['Song c']);
  });
  it('drops handed-off requests missing from Spotify\'s queue', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'u1', rules(), 0);
    q.add(track('b'), 'u2', rules(), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 0, 100);
    expect(q.keepOnly(new Set([r.entry.trackUri]))).toBe(0);
    expect(q.keepOnly(new Set())).toBe(1);
    expect(q.nextToHandOff()?.title).toBe('Song b');
  });
  it('falls back to the expected start when Spotify\'s queue cannot be read', () => {
    const q = new RequestQueue();
    const r = q.add(track('a'), 'u1', rules(), 0);
    if (!r.ok) throw new Error();
    q.markHandedOff(r.entry.id, 0, 100);
    expect(q.dropExpired(100)).toBe(0);
    expect(q.dropExpired(101)).toBe(1);
  });
  it('keeps handed-off entries ahead of waiting ones when restored', () => {
    const q = new RequestQueue([
      { ...entryOf('b'), handedOffAt: undefined },
      { ...entryOf('a'), handedOffAt: 5 },
    ]);
    expect(q.list().map((e) => e.title)).toEqual(['Song a', 'Song b']);
  });
});

function entryOf(id: string) {
  const t = track(id);
  return { id, trackUri: t.uri, trackId: t.id, title: t.name, artist: 'Artist', artistUris: [], durationMs: t.duration_ms, explicit: false, requestedBy: 'u', userKey: 'u', requestedAt: 0 };
}
