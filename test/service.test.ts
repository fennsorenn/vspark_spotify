import { describe, expect, it } from 'vitest';
import type { SpotifyClient } from '../src/core/client.js';
import { DEFAULT_RULES } from '../src/core/requestQueue.js';
import type { SpotifyPlayer } from '../src/core/types.js';
import { SpotifyService } from '../src/backend/service.js';
import { fakeContext } from './fakeSdk.js';
import { player, track } from './fixtures.js';

function fakeClient(state: { player: SpotifyPlayer | null; spotifyQueue?: string[] | 'error' }) {
  const queued: string[] = [];
  let skips = 0;
  const client = {
    player: async () => state.player,
    addToQueue: async (uri: string) => void queued.push(uri),
    queue: async () => {
      if (state.spotifyQueue === 'error') throw new Error('boom');
      return { currently_playing: state.player?.item ?? null, queue: (state.spotifyQueue ?? queued).map((uri) => ({ uri })) };
    },
    next: async () => void skips++,
    searchTrack: async (q: string) => (q === 'missing' ? null : track(q)),
    track: async (id: string) => track(id),
  } as unknown as SpotifyClient;
  return { client, queued, skips: () => skips };
}

describe('SpotifyService', () => {
  it('publishes now playing and routes track changes', async () => {
    const { ctx, published, routed } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const state = { player: player(track('a'), 1000) };
    const { client } = fakeClient(state);
    await svc.pollOnce(client);
    expect(svc.nowPlaying?.title).toBe('Song a');
    expect(published.at(-1)).toHaveProperty('spotifyNowPlaying');
    expect(routed.map((r) => (r.payload as { type: string }).type)).toEqual(['track_changed', 'state_changed']);
    routed.length = 0;
    await svc.pollOnce(client); // nothing changed
    expect(routed).toEqual([]);
  });

  it('hands a request off right away (one song ahead) and shows the requester when it plays', async () => {
    const { ctx, store, published } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const state = { player: player(track('a'), 0) };
    const { client, queued } = fakeClient(state);
    svc.client = () => client;

    expect(await svc.request('b', 'Ada', DEFAULT_RULES)).toMatchObject({ ok: true, position: 1 });
    expect(await svc.request('c', 'Bob', DEFAULT_RULES)).toMatchObject({ ok: true, position: 2 });
    expect(store.get('p1/requests')).toHaveLength(2);

    await svc.pollOnce(client); // 200 s left — b goes over anyway
    expect(queued).toEqual([track('b').uri]);
    const list = published.map((p) => p.spotifyRequests).filter(Boolean).at(-1) as { title: string; locked: boolean }[];
    expect(list.map((e) => [e.title, e.locked])).toEqual([['Song b', true], ['Song c', false]]);
    await svc.pollOnce(client);
    expect(queued).toHaveLength(1); // still only one ahead

    state.player = player(track('b'), 500);
    await svc.pollOnce(client);
    expect(svc.nowPlaying).toMatchObject({ title: 'Song b', requestedBy: 'Ada' });
    expect(queued).toEqual([track('b').uri, track('c').uri]); // next one ahead
    svc.stop();
  });

  it('skips a request removed after hand-off without showing it as now playing', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const state = { player: player(track('a'), 0) };
    const { client, queued, skips } = fakeClient(state);
    svc.client = () => client;
    await svc.request('b', 'Ada', DEFAULT_RULES);
    await svc.request('c', 'Bob', DEFAULT_RULES);
    await svc.pollOnce(client);
    expect(svc.queue.removeLastOf('Ada')?.title).toBe('Song b'); // cancel the locked-in one
    await svc.pollOnce(client);
    expect(queued).toEqual([track('b').uri, track('c').uri]); // replacement handed off

    state.player = player(track('b'), 300);
    await svc.pollOnce(client);
    expect(skips()).toBe(1);
    expect(svc.nowPlaying?.title).toBe('Song a'); // never shown

    state.player = player(track('c'), 200);
    await svc.pollOnce(client);
    expect(svc.nowPlaying).toMatchObject({ title: 'Song c', requestedBy: 'Bob' });
    svc.stop();
  });

  it('drops a handed-off request cleared in the Spotify app and hands off the next', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const state: { player: SpotifyPlayer | null; spotifyQueue?: string[] | 'error' } = { player: player(track('a'), 0) };
    const { client, queued } = fakeClient(state);
    svc.client = () => client;
    await svc.request('b', 'Ada', DEFAULT_RULES);
    await svc.request('c', 'Bob', DEFAULT_RULES);
    await svc.pollOnce(client);
    expect(queued).toEqual([track('b').uri]);

    state.spotifyQueue = []; // cleared in Spotify
    state.player = player(track('x'), 0); // a playlist song starts instead
    await svc.pollOnce(client);
    expect(svc.queue.upcoming().map((e) => e.title)).toEqual(['Song c']);
    expect(queued).toEqual([track('b').uri, track('c').uri]);
    svc.stop();
  });

  it('keeps a handed-off request that is still queued behind songs queued in Spotify', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const state: { player: SpotifyPlayer | null; spotifyQueue?: string[] | 'error' } = { player: player(track('a'), 0) };
    const { client, queued } = fakeClient(state);
    svc.client = () => client;
    await svc.request('b', 'Ada', DEFAULT_RULES);
    await svc.request('c', 'Bob', DEFAULT_RULES);
    await svc.pollOnce(client);
    state.spotifyQueue = [track('b').uri];
    state.player = player(track('m'), 0); // the streamer's own queued song
    await svc.pollOnce(client);
    expect(queued).toEqual([track('b').uri]); // b still ahead, c waits
    expect(svc.queue.upcoming()[0]).toMatchObject({ title: 'Song b', handedOffAt: expect.any(Number) });
    svc.stop();
  });

  it('does not hand off while Spotify has nothing loaded', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const { client, queued } = fakeClient({ player: null });
    svc.client = () => client;
    await svc.request('b', 'Ada', DEFAULT_RULES);
    await svc.pollOnce(client);
    expect(queued).toEqual([]);
    svc.stop();
  });

  it('reports not found, unsupported links and empty queries', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1');
    const { client } = fakeClient({ player: null });
    svc.client = () => client;
    expect(await svc.request('missing', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await svc.request('https://youtu.be/x', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(await svc.request('', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'empty' });
    svc.stop();
  });
});
