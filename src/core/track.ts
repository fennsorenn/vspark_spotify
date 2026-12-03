import type { NowPlaying, SpotifyImage, SpotifyPlayer, SpotifyTrack } from './types.js';

function pickImage(images: SpotifyImage[], want: 'large' | 'small'): string {
  if (!images.length) return '';
  const sorted = [...images].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return (want === 'large' ? sorted[0] : sorted[sorted.length - 1])!.url;
}

export function artistLine(track: Pick<SpotifyTrack, 'artists'>): string {
  return track.artists.map((a) => a.name).join(', ');
}

/** Map a player snapshot to the published shape; `null` when nothing (or a
 *  podcast/ad without track data) is playing. */
export function toNowPlaying(
  player: SpotifyPlayer | null,
  now: number,
  requestedBy = ''
): NowPlaying | null {
  const t = player?.item;
  if (!player || !t || (t.type && t.type !== 'track')) return null;
  const progressMs = player.progress_ms ?? 0;
  return {
    trackUri: t.uri,
    title: t.name,
    artist: artistLine(t),
    artists: t.artists.map((a) => a.name),
    album: t.album.name,
    coverUrl: pickImage(t.album.images, 'large'),
    coverUrlSmall: pickImage(t.album.images, 'small'),
    trackUrl: t.external_urls?.spotify ?? '',
    durationMs: t.duration_ms,
    progressMs,
    startedAt: now - progressMs,
    isPlaying: player.is_playing,
    explicit: t.explicit,
    requestedBy,
  };
}

/** Milliseconds until the track ends, or Infinity when paused/unknown. */
export function remainingMs(np: NowPlaying | null, now: number): number {
  if (!np || !np.isPlaying) return Infinity;
  return Math.max(0, np.startedAt + np.durationMs - now);
}
