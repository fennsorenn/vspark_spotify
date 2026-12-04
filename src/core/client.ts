import type { SpotifyPlayer, SpotifyTrack, SpotifyUser } from './types.js';

export const API_BASE = 'https://api.spotify.com/v1';

export class SpotifyApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    message: string
  ) {
    super(message);
    this.name = 'SpotifyApiError';
  }
  /** Player control without Premium answers 403 with reason PREMIUM_REQUIRED. */
  get premiumRequired(): boolean {
    return this.status === 403 && this.reason === 'PREMIUM_REQUIRED';
  }
  /** 404 NO_ACTIVE_DEVICE: Spotify is not open anywhere. */
  get noActiveDevice(): boolean {
    return this.status === 404 && this.reason === 'NO_ACTIVE_DEVICE';
  }
}

export interface ClientDeps {
  fetch: typeof fetch;
  /** Runs `fn` with a valid access token (the host refreshes it). */
  withToken<T>(fn: (token: string) => Promise<T>): Promise<T>;
  /** Called after a 401 so the next `withToken` refreshes. */
  invalidate(): void;
  /** Injectable for tests. */
  sleep?(ms: number): Promise<void>;
  now?(): number;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Thin Spotify Web API client. Handles: 401 → refresh once and retry; 429 →
 * honour `Retry-After` (once per call, and every call waits while a limit is
 * active); 204 → `null`. Everything else throws `SpotifyApiError`.
 *
 * Endpoint paths were written from memory of the Web API reference — re-check
 * them (especially library / playlist item paths) against the current docs.
 */
export class SpotifyClient {
  private limitedUntil = 0;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(private readonly deps: ClientDeps) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? Date.now;
  }

  /** True while Spotify asked us to back off. */
  get rateLimited(): boolean {
    return this.now() < this.limitedUntil;
  }

  async request<T>(
    method: string,
    path: string,
    opts: { query?: Record<string, string | number | undefined>; body?: unknown } = {}
  ): Promise<T | null> {
    const url = new URL(API_BASE + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));

    let retried401 = false;
    let retried429 = false;
    for (;;) {
      const wait = this.limitedUntil - this.now();
      if (wait > 0) await this.sleep(wait);
      const res = await this.deps.withToken((token) =>
        this.deps.fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        })
      );
      if (res.status === 401 && !retried401) {
        retried401 = true;
        this.deps.invalidate();
        continue;
      }
      if (res.status === 429) {
        const seconds = Number(res.headers.get('Retry-After') ?? '1');
        this.limitedUntil = this.now() + (Number.isFinite(seconds) ? seconds : 1) * 1000;
        if (!retried429) {
          retried429 = true;
          continue;
        }
      }
      if (res.status === 204) return null;
      const text = await res.text();
      // Some write endpoints answer 200 with a non-JSON body (add-to-queue
      // returns a bare id), so a body that does not parse is not a failure.
      let json: unknown = null;
      try {
        json = text ? (JSON.parse(text) as unknown) : null;
      } catch {
        json = null;
      }
      if (!res.ok) {
        const err = (json as { error?: { message?: string; reason?: string } } | null)?.error;
        throw new SpotifyApiError(res.status, err?.reason ?? '', err?.message ?? `Spotify ${method} ${path}: ${res.status}`);
      }
      return json as T;
    }
  }

  me() {
    return this.request<SpotifyUser>('GET', '/me');
  }
  player() {
    return this.request<SpotifyPlayer>('GET', '/me/player');
  }
  track(id: string) {
    return this.request<SpotifyTrack>('GET', `/tracks/${encodeURIComponent(id)}`);
  }
  async searchTrack(text: string, market = 'from_token'): Promise<SpotifyTrack | null> {
    const res = await this.request<{ tracks: { items: SpotifyTrack[] } }>('GET', '/search', {
      query: { q: text, type: 'track', limit: 1, market },
    });
    return res?.tracks.items[0] ?? null;
  }
  /** Spotify's queue: queued items followed by upcoming context items (only
   *  the next ~20). Read-only — the API cannot remove or reorder entries. */
  queue() {
    return this.request<{ currently_playing: { uri: string } | null; queue: { uri: string }[] }>('GET', '/me/player/queue');
  }
  addToQueue(uri: string) {
    return this.request<void>('POST', '/me/player/queue', { query: { uri } });
  }
  next() {
    return this.request<void>('POST', '/me/player/next');
  }
  previous() {
    return this.request<void>('POST', '/me/player/previous');
  }
  play() {
    return this.request<void>('PUT', '/me/player/play');
  }
  pause() {
    return this.request<void>('PUT', '/me/player/pause');
  }
  setVolume(percent: number) {
    const v = Math.max(0, Math.min(100, Math.round(percent)));
    return this.request<void>('PUT', '/me/player/volume', { query: { volume_percent: v } });
  }
  saveTrack(id: string) {
    return this.request<void>('PUT', '/me/tracks', { query: { ids: id } });
  }
  addToPlaylist(playlistId: string, uri: string) {
    return this.request<unknown>('POST', `/playlists/${encodeURIComponent(playlistId)}/tracks`, { body: { uris: [uri] } });
  }
  removeFromPlaylist(playlistId: string, uri: string) {
    return this.request<unknown>('DELETE', `/playlists/${encodeURIComponent(playlistId)}/tracks`, {
      body: { tracks: [{ uri }] },
    });
  }
}

/** Accepts a playlist id, `spotify:playlist:<id>` or an open.spotify.com link. */
export function playlistIdOf(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  const m = /(?:playlist[:/])([A-Za-z0-9]{22})/.exec(s);
  return m ? m[1]! : /^[A-Za-z0-9]{22}$/.test(s) ? s : '';
}
