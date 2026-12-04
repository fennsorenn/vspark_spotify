import { describe, expect, it, vi } from 'vitest';
import { SpotifyApiError, SpotifyClient } from '../src/core/client.js';
import { jsonResponse, track } from './fixtures.js';

function setup(responses: Response[]) {
  const calls: { url: string; init?: RequestInit; token: string }[] = [];
  let token = 't1';
  const invalidate = vi.fn(() => {
    token = 't2';
  });
  let now = 0;
  const sleeps: number[] = [];
  const client = new SpotifyClient({
    fetch: (async (url: URL, init?: RequestInit) => {
      calls.push({ url: String(url), init, token: (init?.headers as Record<string, string>).Authorization });
      return responses.shift()!;
    }) as unknown as typeof fetch,
    withToken: (fn) => fn(token),
    invalidate,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
    now: () => now,
  });
  return { client, calls, invalidate, sleeps };
}

describe('SpotifyClient', () => {
  it('returns null on 204 (nothing playing)', async () => {
    const { client } = setup([jsonResponse(204)]);
    expect(await client.player()).toBeNull();
  });

  it('treats a 200 with a non-JSON body as success (add-to-queue)', async () => {
    const { client, calls } = setup([new Response('mCubbGl_RF1x', { status: 200 })]);
    await expect(client.addToQueue('spotify:track:abc')).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('still reports an error status whose body is not JSON', async () => {
    const { client } = setup([new Response('Bad gateway', { status: 502 })]);
    await expect(client.addToQueue('spotify:track:abc')).rejects.toBeInstanceOf(SpotifyApiError);
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    const { client, calls, invalidate } = setup([jsonResponse(401, { error: { status: 401 } }), jsonResponse(200, { id: 'me' })]);
    expect(await client.me()).toEqual({ id: 'me' });
    expect(invalidate).toHaveBeenCalledOnce();
    expect(calls.map((c) => c.token)).toEqual(['Bearer t1', 'Bearer t2']);
  });

  it('waits for Retry-After on 429 and retries once', async () => {
    const t = track('a');
    const { client, sleeps } = setup([
      jsonResponse(429, undefined, { 'Retry-After': '3' }),
      jsonResponse(200, { tracks: { items: [t] } }),
    ]);
    expect((await client.searchTrack('x'))?.uri).toBe(t.uri);
    expect(sleeps).toEqual([3000]);
  });

  it('maps PREMIUM_REQUIRED and NO_ACTIVE_DEVICE', async () => {
    const { client } = setup([
      jsonResponse(403, { error: { status: 403, message: 'Premium required', reason: 'PREMIUM_REQUIRED' } }),
      jsonResponse(404, { error: { status: 404, message: 'No device', reason: 'NO_ACTIVE_DEVICE' } }),
    ]);
    const e1 = await client.next().catch((e) => e);
    expect(e1).toBeInstanceOf(SpotifyApiError);
    expect(e1.premiumRequired).toBe(true);
    const e2 = await client.play().catch((e) => e);
    expect(e2.noActiveDevice).toBe(true);
  });

  it('clamps volume and encodes the queue URI', async () => {
    const { client, calls } = setup([jsonResponse(204), jsonResponse(204)]);
    await client.setVolume(140);
    await client.addToQueue('spotify:track:abc');
    expect(calls[0]!.url).toContain('volume_percent=100');
    expect(calls[1]!.url).toContain('uri=spotify%3Atrack%3Aabc');
  });
});
