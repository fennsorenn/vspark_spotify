import { describe, expect, it } from 'vitest';
import { playlistIdOf } from '../src/core/client.js';
import { diffPlayback, nextPollDelay, DEFAULT_POLL } from '../src/core/monitor.js';
import { fromPayload, parseTrackQuery } from '../src/core/parse.js';
import { fill } from '../src/core/reply.js';
import { SCOPES } from '../src/shared/ids.js';
import { remainingMs, toNowPlaying } from '../src/core/track.js';
import { player, track } from './fixtures.js';

const ID = '4uLU6hMCjMI75M1A2tKUQC';

describe('parseTrackQuery', () => {
  it('reads URIs and links (with intl prefix and query string)', () => {
    expect(parseTrackQuery(`spotify:track:${ID}`)).toEqual({ kind: 'id', id: ID });
    expect(parseTrackQuery(`https://open.spotify.com/intl-de/track/${ID}?si=abc`)).toEqual({ kind: 'id', id: ID });
  });
  it('treats other links as unsupported and text as search', () => {
    expect(parseTrackQuery('https://youtu.be/xyz')).toEqual({ kind: 'unsupported', host: 'youtu.be' });
    expect(parseTrackQuery('  never gonna give you up ')).toEqual({ kind: 'search', text: 'never gonna give you up' });
    expect(parseTrackQuery('   ')).toEqual({ kind: 'empty' });
  });
  it('extracts query and user from trigger payloads', () => {
    expect(fromPayload('song')).toEqual({ query: 'song', user: '' });
    expect(fromPayload({ message: 'song', displayName: 'Ada' })).toEqual({ query: 'song', user: 'Ada' });
  });
});

describe('playlistIdOf', () => {
  it('accepts ids, URIs and links', () => {
    expect(playlistIdOf(ID)).toBe(ID);
    expect(playlistIdOf(`spotify:playlist:${ID}`)).toBe(ID);
    expect(playlistIdOf(`https://open.spotify.com/playlist/${ID}?si=1`)).toBe(ID);
    expect(playlistIdOf('nope')).toBe('');
  });
});

describe('toNowPlaying', () => {
  it('maps a player snapshot', () => {
    const np = toNowPlaying(player(track('x'), 50_000), 1_000_000)!;
    expect(np).toMatchObject({ title: 'Song x', artist: 'Artist', coverUrl: 'https://i.scdn.co/large', coverUrlSmall: 'https://i.scdn.co/small', startedAt: 950_000 });
    expect(remainingMs(np, 1_000_000)).toBe(150_000);
  });
  it('is null for nothing playing or non-tracks', () => {
    expect(toNowPlaying(null, 0)).toBeNull();
    expect(toNowPlaying(player(track('x', { type: 'episode' })), 0)).toBeNull();
  });
});

describe('monitor', () => {
  const a = toNowPlaying(player(track('a')), 0);
  const b = toNowPlaying(player(track('b')), 0);
  it('reports track and state changes, not progress', () => {
    expect(diffPlayback(a, b).map((e) => e.type)).toEqual(['track_changed']);
    expect(diffPlayback(a, { ...a!, isPlaying: false }).map((e) => e.type)).toEqual(['state_changed']);
    expect(diffPlayback(a, { ...a!, progressMs: 99 })).toEqual([]);
    expect(diffPlayback(null, null)).toEqual([]);
  });
  it('polls faster near the end of a track and slowly when idle', () => {
    const np = toNowPlaying(player(track('a'), 195_000), 0); // 5 s left
    expect(nextPollDelay(np, 0)).toBe(DEFAULT_POLL.nearEndMs);
    expect(nextPollDelay(null, 0)).toBe(DEFAULT_POLL.idleMs);
    expect(nextPollDelay(toNowPlaying(player(track('a'), 0), 0), 0)).toBe(DEFAULT_POLL.activeMs);
    const almost = toNowPlaying(player(track('a'), 200_000 - 13_000), 0); // 13 s left
    expect(nextPollDelay(almost, 0)).toBe(DEFAULT_POLL.nearEndMs);
  });
});

describe('fill', () => {
  it('replaces known and blanks unknown placeholders', () => {
    expect(fill('${user} → ${title} ${nope}', { user: 'Ada', title: 'X' })).toBe('Ada → X ');
  });
});

describe('SCOPES', () => {
  it('includes user-read-private (search with market=from_token needs it)', () => {
    expect(SCOPES).toContain('user-read-private');
  });
});
