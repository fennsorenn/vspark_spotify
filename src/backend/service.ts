import type { BackendContext } from '@vspark/plugin-sdk';
import { SpotifyApiError, SpotifyClient } from '../core/client.js';
import { diffPlayback, nextPollDelay } from '../core/monitor.js';
import { parseTrackQuery } from '../core/parse.js';
import {
  RequestQueue,
  type QueueRules,
  type RejectReason,
  type RequestEntry,
} from '../core/requestQueue.js';
import { remainingMs, toNowPlaying } from '../core/track.js';
import { SpotifyCodes } from '../core/spotifyCode.js';
import type { NowPlaying, SpotifyTrack } from '../core/types.js';
import { CONSUMER_KINDS, FIELD, K, PROVIDER } from '../shared/ids.js';

/** Slack added to a handed-off request's expected start (fallback expiry). */
const EXPECT_MARGIN_MS = 60_000;
/** Poll this fast while a cancelled request is about to come up. */
const SKIP_POLL_MS = 500;
/** Window before the end of the current track in which SKIP_POLL_MS applies. */
const SKIP_WINDOW_MS = 3000;
/** Don't retry a failed hand-off more often than this. */
const HANDOFF_RETRY_MS = 30_000;

export type RequestOutcome =
  | { ok: true; entry: RequestEntry; position: number; track: SpotifyTrack; query: string }
  | { ok: false; reason: RejectReason; track?: SpotifyTrack; query: string; message?: string };

/**
 * One per loaded project. Owns the poll loop for the project's Spotify account,
 * the managed request queue (persisted in plugin storage) and the published
 * data fields. One account per project (decided: user, 2026-11-26) — the
 * service always uses the project's default Spotify account.
 */
export class SpotifyService {
  readonly queue: RequestQueue;
  private current: NowPlaying | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Until start(): nothing is scheduled (also keeps tests timer-free). */
  private stopped = true;
  private polling = false;
  private clientFor: { accountId: string; client: SpotifyClient } | undefined;
  /** Just skipped a cancelled request: poll again quickly for what follows. */
  private skipped = false;
  private handOffFailedAt = 0;
  private readonly codes: SpotifyCodes;

  constructor(
    private readonly ctx: BackendContext,
    private readonly fetchImpl: typeof fetch,
    readonly projectId: string
  ) {
    this.codes = new SpotifyCodes(fetchImpl);
    const store = ctx.storage.project(projectId);
    this.queue = new RequestQueue(store.get<RequestEntry[]>('requests') ?? [], (items) => {
      store.set('requests', items);
      this.publishRequests();
      // A removal may have cancelled the locked-in request: hand off the next.
      if (!this.polling) this.poke();
    });
  }

  get nowPlaying(): NowPlaying | null {
    return this.current;
  }

  /** The project's Spotify client, or undefined when no account is connected. */
  client(): SpotifyClient | undefined {
    const acc = this.ctx.accounts.defaultFor(this.projectId, PROVIDER);
    if (!acc) return undefined;
    if (this.clientFor?.accountId !== acc.id) {
      const accounts = this.ctx.accounts;
      this.clientFor = {
        accountId: acc.id,
        client: new SpotifyClient({
          fetch: this.fetchImpl,
          withToken: (fn) => accounts.withToken(acc.id, fn),
          invalidate: () => accounts.invalidate(acc.id),
        }),
      };
    }
    return this.clientFor.client;
  }

  start(): void {
    this.stopped = false;
    // Seed the fields so templates can reference them before the first poll.
    this.ctx.data.publish(this.projectId, { [FIELD.nowPlaying]: this.current });
    this.publishRequests();
    this.schedule(0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** Poll right away (after a control action, a graph start, an account change). */
  poke(): void {
    this.schedule(250);
  }

  private wanted(): boolean {
    return (
      this.ctx.logic.hasConsumers(this.projectId, CONSUMER_KINDS) ||
      this.ctx.data.isReferenced(this.projectId, FIELD.nowPlaying) ||
      this.queue.list().length > 0
    );
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  private async tick(): Promise<void> {
    if (this.polling || this.stopped) return;
    this.polling = true;
    let delay = 10_000;
    try {
      const client = this.wanted() ? this.client() : undefined;
      if (client) {
        await this.pollOnce(client);
        delay = this.pollDelay(Date.now());
      }
    } catch (e) {
      if (!(e instanceof SpotifyApiError && e.status === 429)) this.ctx.log.warn('poll failed:', (e as Error).message);
      delay = 15_000;
    } finally {
      this.polling = false;
      this.schedule(delay);
    }
  }

  private pollDelay(now: number): number {
    if (this.skipped) {
      this.skipped = false;
      return SKIP_POLL_MS;
    }
    if (this.queue.cancelledIsNext() && remainingMs(this.current, now) <= SKIP_WINDOW_MS) return SKIP_POLL_MS;
    return nextPollDelay(this.current, now);
  }

  /** Exposed for tests. */
  async pollOnce(client: SpotifyClient): Promise<void> {
    const now = Date.now();
    const player = await client.player();
    let next = toNowPlaying(player, now);
    if (next && next.trackUri !== this.current?.trackUri) {
      const hit = this.queue.onTrackChanged(next.trackUri);
      if (hit?.cancelled) {
        // Removed after it was locked in: skip it. Viewers never see it as
        // "now playing" — `current` stays on the previous track until the
        // track after it shows up.
        try {
          await client.next();
          this.skipped = true;
          return;
        } catch (e) {
          this.ctx.log.warn(`could not skip removed request "${hit.entry.title}":`, (e as Error).message);
        }
      } else if (hit) {
        next = { ...next, requestedBy: hit.entry.requestedBy };
      } else if (this.queue.handedOff().length) {
        await this.verifyHandedOff(client, now);
      }
    } else if (next && this.current) {
      next = { ...next, requestedBy: this.current.requestedBy };
    }
    const events = diffPlayback(this.current, next);
    const changed =
      events.length > 0 ||
      // A seek moves startedAt; republish when it drifts more than 2 s.
      Math.abs((next?.startedAt ?? 0) - (this.current?.startedAt ?? 0)) > 2000;
    next = this.withCode(next);
    this.current = next;
    if (changed) this.ctx.data.publish(this.projectId, { [FIELD.nowPlaying]: next });
    for (const ev of events) this.ctx.logic.routeEvent(this.projectId, K.nowPlaying, 'event', ev);

    await this.handOffNext(client, now);
  }

  /** `np` with its track's Spotify Code when known; else fetches it and
   *  publishes again once it arrives (if that track still plays). */
  private withCode(np: NowPlaying | null): NowPlaying | null {
    if (!np || np.code) return np;
    const code = this.codes.get(np.trackUri);
    if (code) return { ...np, code };
    if (code === undefined)
      void this.codes.load(np.trackUri).then((c) => {
        if (!c || this.stopped || this.current?.trackUri !== np.trackUri) return;
        this.current = { ...this.current, code: c };
        this.ctx.data.publish(this.projectId, { [FIELD.nowPlaying]: this.current });
      });
    return np;
  }

  /** An unexpected track started while requests are handed off: drop the ones
   *  Spotify's queue no longer has (cleared or removed in the Spotify app). */
  private async verifyHandedOff(client: SpotifyClient, now: number): Promise<void> {
    try {
      const q = await client.queue();
      const present = new Set<string>();
      if (q?.currently_playing?.uri) present.add(q.currently_playing.uri);
      for (const item of q?.queue ?? []) present.add(item.uri);
      this.queue.keepOnly(present);
    } catch (e) {
      this.ctx.log.warn('could not read the Spotify queue:', (e as Error).message);
      this.queue.dropExpired(now);
    }
  }

  /** Keep one request handed off ahead ("one song ahead"). Waits while
   *  Spotify has nothing loaded (no active device to queue on). */
  private async handOffNext(client: SpotifyClient, now: number): Promise<void> {
    if (!this.current || now - this.handOffFailedAt < HANDOFF_RETRY_MS) return;
    const entry = this.queue.nextToHandOff();
    if (entry) await this.handOff(client, entry, now);
  }

  private async handOff(client: SpotifyClient, entry: RequestEntry, now: number): Promise<boolean> {
    const left = this.current ? Math.max(0, this.current.durationMs - this.current.progressMs) : 0;
    const expectedBy = now + left + this.queue.handedOffDurationMs() + EXPECT_MARGIN_MS;
    try {
      await client.addToQueue(entry.trackUri);
      this.queue.markHandedOff(entry.id, now, expectedBy);
      this.handOffFailedAt = 0;
      return true;
    } catch (e) {
      this.handOffFailedAt = now;
      this.ctx.log.warn(`could not hand off "${entry.title}":`, (e as Error).message);
      return false;
    }
  }

  /** Resolve a chatter's query and add it to the managed queue. */
  async request(query: string, user: string, rules: QueueRules): Promise<RequestOutcome> {
    const client = this.client();
    if (!client) return { ok: false, reason: 'error', query, message: 'no Spotify account connected' };
    const q = parseTrackQuery(query);
    if (q.kind === 'empty') return { ok: false, reason: 'empty', query };
    if (q.kind === 'unsupported') return { ok: false, reason: 'unsupported', query };
    let track: SpotifyTrack | null;
    try {
      track = q.kind === 'id' ? await client.track(q.id) : await client.searchTrack(q.text);
    } catch (e) {
      if (e instanceof SpotifyApiError && (e.status === 404 || e.status === 400)) track = null;
      else return { ok: false, reason: 'error', query, message: (e as Error).message };
    }
    if (!track) return { ok: false, reason: 'not_found', query };
    const res = this.queue.add(track, user, rules, Date.now(), this.current?.trackUri);
    if (res.ok) {
      this.poke();
      return { ...res, track, query };
    }
    return { ok: false, reason: res.reason, track, query };
  }

  /** Skip the current track. A request is normally already handed off, so the
   *  skip lands on it; if not, the next one is handed off first. */
  async skip(): Promise<void> {
    const client = this.client();
    if (!client) throw new Error('no Spotify account connected');
    const next = this.queue.nextToHandOff();
    if (next) await this.handOff(client, next, Date.now());
    await client.next();
    this.poke();
  }

  private publishRequests() {
    const items = this.queue.upcoming().map((e, i) => ({
      position: i + 1,
      /** Already in Spotify's queue: plays next; removing it skips it there. */
      locked: e.handedOffAt !== undefined,
      title: e.title,
      artist: e.artist,
      requestedBy: e.requestedBy,
      durationMs: e.durationMs,
    }));
    this.ctx.data.publish(this.projectId, { [FIELD.requests]: items });
  }
}
