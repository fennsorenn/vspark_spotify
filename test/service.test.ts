import { describe, expect, it } from 'vitest';
import type { SpotifyClient } from '../src/core/client.js';
import { DEFAULT_RULES } from '../src/core/requestQueue.js';
import type { SpotifyPlayer } from '../src/core/types.js';
import { SpotifyService } from '../src/backend/service.js';
import { fakeContext } from './fakeSdk.js';
import { player, track } from './fixtures.js';

function fakeClient(state: { player: SpotifyPlayer | null }) {
  const queued: string[] = [];
  const client = {
    player: async () => state.player,
    addToQueue: async (uri: string) => void queued.push(uri),
    next: async () => {},
    searchTrack: async (q: string) => (q === 'missing' ? null : track(q)),
    track: async (id: string) => track(id),
  } as unknown as SpotifyClient;
  return { client, queued };
}

describe('SpotifyService', () => {
  it('publishes now playing and routes track changes', async () => {
    const { ctx, published, routed } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1', { handOffLeadMs: 8000 });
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

  it('runs a request through hand-off to "now playing" with the requester', async () => {
    const { ctx, store } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1', { handOffLeadMs: 8000 });
    const state = { player: player(track('a'), 0) };
    const { client, queued } = fakeClient(state);
    svc.client = () => client;

    const r = await svc.request('b', 'Ada', DEFAULT_RULES);
    expect(r).toMatchObject({ ok: true, position: 1 });
    expect(store.get('p1/requests')).toHaveLength(1);

    await svc.pollOnce(client); // 200 s left → no hand-off
    expect(queued).toEqual([]);
    state.player = player(track('a'), 195_000); // 5 s left
    await svc.pollOnce(client);
    expect(queued).toEqual([track('b').uri]);
    state.player = player(track('b'), 500);
    await svc.pollOnce(client);
    expect(svc.nowPlaying).toMatchObject({ title: 'Song b', requestedBy: 'Ada' });
    expect(svc.queue.list()).toHaveLength(0);
    svc.stop();
  });

  it('reports not found, unsupported links and empty queries', async () => {
    const { ctx } = fakeContext();
    const svc = new SpotifyService(ctx, fetch, 'p1', { handOffLeadMs: 8000 });
    const { client } = fakeClient({ player: null });
    svc.client = () => client;
    expect(await svc.request('missing', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await svc.request('https://youtu.be/x', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'unsupported' });
    expect(await svc.request('', 'u', DEFAULT_RULES)).toMatchObject({ ok: false, reason: 'empty' });
    svc.stop();
  });
});
