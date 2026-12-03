import type { SpotifyPlayer, SpotifyTrack } from '../src/core/types.js';

export function track(id: string, over: Partial<SpotifyTrack> = {}): SpotifyTrack {
  const tid = id.padEnd(22, '0').slice(0, 22);
  return {
    id: tid,
    uri: `spotify:track:${tid}`,
    name: `Song ${id}`,
    duration_ms: 200_000,
    explicit: false,
    artists: [{ id: 'a1'.padEnd(22, '0'), uri: `spotify:artist:${'a1'.padEnd(22, '0')}`, name: 'Artist' }],
    album: {
      name: 'Album',
      images: [
        { url: 'https://i.scdn.co/large', width: 640, height: 640 },
        { url: 'https://i.scdn.co/small', width: 64, height: 64 },
      ],
    },
    external_urls: { spotify: `https://open.spotify.com/track/${tid}` },
    type: 'track',
    ...over,
  };
}

export function player(t: SpotifyTrack | null, progress = 0, playing = true): SpotifyPlayer {
  return { is_playing: playing, progress_ms: progress, item: t, device: { id: 'd', name: 'PC', volume_percent: 40 } };
}

export function jsonResponse(status: number, body?: unknown, headers: Record<string, string> = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
