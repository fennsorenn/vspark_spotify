import type { BackendContext } from '@vspark/plugin-sdk';
import { SpotifyApiError, SpotifyClient } from '../core/client.js';
import { diffPlayback, nextPollDelay } from '../core/monitor.js';
import { parseTrackQuery } from '../core/parse.js';
import {
  RequestQueue,
  shouldHandOff,
  type QueueRules,
  type RejectReason,
  type RequestEntry,
} from '../core/requestQueue.js';
import { remainingMs, toNowPlaying } from '../core/track.js';
import type { NowPlaying, SpotifyTrack } from '../core/types.js';
import { CONSUMER_KINDS, FIELD, K, PROVIDER } from '../shared/ids.js';

export interface ServiceOptions {
  /** Hand the next request to Spotify this long before the current track ends. */
  handOffLeadMs: number;
}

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
  private stopped = false;
  private polling = false;
  private clientFor: { accountId: string; client: SpotifyClient } | undefined;

  constructor(
    private readonly ctx: BackendContext,
    private readonly fetchImpl: typeof fetch,
    readonly projectId: string,
    private readonly opts: ServiceOptions
  ) {
    const store = ctx.storage.project(projectId);
    this.queue = new RequestQueue(store.get<RequestEntry[]>('requests') ?? [], (items) => {
      store.set('requests', items);
      this.publishRequests();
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
        delay = nextPollDelay(this.current, Date.now());
      }
    } catch (e) {
      if (!(e instanceof SpotifyApiError && e.status === 429)) this.ctx.log.warn('poll failed:', (e as Error).message);
      delay = 15_000;
    } finally {
      this.polling = false;
      this.schedule(delay);
    }
  }

  /** Exposed for tests. */
  async pollOnce(client: SpotifyClient): Promise<void> {
    const now = Date.now();
    const player = await client.player();
    let next = toNowPlaying(player, now);
    if (next && next.trackUri !== this.current?.trackUri) {
      const started = this.queue.onTrackStarted(next.trackUri, now);
      if (started) next = { ...next, requestedBy: started.requestedBy };
    } else if (next && this.current) {
      next = { ...next, requestedBy: this.current.requestedBy };
    }
    const events = diffPlayback(this.current, next);
    const changed =
      events.length > 0 ||
      // A seek moves startedAt; republish when it drifts more than 2 s.
      Math.abs((next?.startedAt ?? 0) - (this.current?.startedAt ?? 0)) > 2000;
    this.current = next;
    if (changed) this.ctx.data.publish(this.projectId, { [FIELD.nowPlaying]: next });
    for (const ev of events) this.ctx.logic.routeEvent(this.projectId, K.nowPlaying, 'event', ev);

    const handOff = shouldHandOff(remainingMs(next, now), this.opts.handOffLeadMs, this.queue);
    if (handOff) await this.handOff(client, handOff);
  }

  private async handOff(client: SpotifyClient, entry: RequestEntry): Promise<void> {
    try {
      await client.addToQueue(entry.trackUri);
      this.queue.markHandedOff(entry.id, Date.now());
    } catch (e) {
      this.ctx.log.warn(`could not hand off "${entry.title}":`, (e as Error).message);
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

  /** Skip the current track. In the managed queue the next request goes to
   *  Spotify first, so the skip lands on it. */
  async skip(): Promise<void> {
    const client = this.client();
    if (!client) throw new Error('no Spotify account connected');
    const next = this.queue.nextToHandOff();
    if (next) await this.handOff(client, next);
    await client.next();
    this.poke();
  }

  private publishRequests() {
    const items = this.queue.pending().map((e, i) => ({
      position: i + 1,
      title: e.title,
      artist: e.artist,
      requestedBy: e.requestedBy,
      durationMs: e.durationMs,
    }));
    this.ctx.data.publish(this.projectId, { [FIELD.requests]: items });
  }
}
