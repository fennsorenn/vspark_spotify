import { artistLine } from './track.js';
import type { SpotifyTrack } from './types.js';

/**
 * The managed request queue (decided: user, 2026-11-26).
 *
 * Spotify's Web API can only read its queue and append to it, so requests wait
 * here and exactly one is kept handed off to Spotify ahead of time ("one song
 * ahead", decided: user, 2026-12-04). A waiting request can be removed or
 * reordered; a handed-off one can only be cancelled — the service then skips
 * it when it comes up and hands off the next request right away.
 */

export interface RequestEntry {
  id: string;
  trackUri: string;
  trackId: string;
  title: string;
  artist: string;
  artistUris: string[];
  durationMs: number;
  explicit: boolean;
  requestedBy: string;
  /** Lowercased requester key for limits. */
  userKey: string;
  requestedAt: number;
  /** Set once pushed to Spotify's queue; it can no longer be removed there. */
  handedOffAt?: number;
  /** Fallback deadline (epoch ms) by which a handed-off request should have
   *  started; used only when Spotify's queue cannot be read. */
  expectedBy?: number;
  /** Removed after hand-off: skipped when it comes up instead of played. */
  cancelledAt?: number;
}

/** Fallback for handed-off entries persisted without `expectedBy`. */
const LEGACY_STALE_MS = 30 * 60_000;

export interface QueueRules {
  /** Pending requests per user; 0 = unlimited. */
  maxPerUser: number;
  /** Longest allowed track in seconds; 0 = unlimited. */
  maxLengthSec: number;
  blockExplicit: boolean;
  /** Track / artist URIs or ids, or artist / title names (case-insensitive). */
  blocklist: string[];
  /** Total pending requests; 0 = unlimited. */
  maxQueueLength: number;
}

export const DEFAULT_RULES: QueueRules = {
  maxPerUser: 2,
  maxLengthSec: 600,
  blockExplicit: false,
  blocklist: [],
  maxQueueLength: 50,
};

export type RejectReason =
  | 'empty'
  | 'unsupported'
  | 'not_found'
  | 'user_limit'
  | 'queue_full'
  | 'too_long'
  | 'explicit'
  | 'blocked'
  | 'duplicate'
  | 'error';

export type AddResult =
  | { ok: true; entry: RequestEntry; position: number }
  | { ok: false; reason: RejectReason };

function blockKeyMatches(track: SpotifyTrack, rule: string): boolean {
  const r = rule.trim().toLowerCase();
  if (!r) return false;
  if (r === track.uri.toLowerCase() || r === track.id.toLowerCase()) return true;
  if (r === track.name.toLowerCase()) return true;
  return track.artists.some(
    (a) => r === a.uri.toLowerCase() || r === (a.id ?? '').toLowerCase() || r === a.name.toLowerCase()
  );
}

export function normalizeRules(raw: unknown): QueueRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : d);
  const list = Array.isArray(r.blocklist)
    ? r.blocklist
    : typeof r.blocklist === 'string'
      ? r.blocklist.split(/[,\n]/)
      : [];
  return {
    maxPerUser: n(r.maxPerUser, DEFAULT_RULES.maxPerUser),
    maxLengthSec: n(r.maxLengthSec, DEFAULT_RULES.maxLengthSec),
    blockExplicit: r.blockExplicit === true,
    blocklist: list.map((s) => String(s).trim()).filter(Boolean),
    maxQueueLength: n(r.maxQueueLength, DEFAULT_RULES.maxQueueLength),
  };
}

export class RequestQueue {
  private items: RequestEntry[];
  private seq = 0;

  constructor(initial: RequestEntry[] = [], private readonly onChange: (items: RequestEntry[]) => void = () => {}) {
    // Handed-off entries first (in Spotify's order), then the waiting ones.
    this.items = [...initial.filter((e) => e.handedOffAt !== undefined), ...initial.filter((e) => e.handedOffAt === undefined)];
  }

  /** Everything tracked: handed-off entries (incl. cancelled) first, then waiting ones. */
  list(): readonly RequestEntry[] {
    return this.items;
  }

  /** Waiting requests, not yet handed off. */
  pending(): RequestEntry[] {
    return this.items.filter((e) => e.handedOffAt === undefined);
  }

  /** Handed off to Spotify, in the order Spotify will play them (incl. cancelled). */
  handedOff(): RequestEntry[] {
    return this.items.filter((e) => e.handedOffAt !== undefined);
  }

  /** What viewers see as the request queue: the locked-in request (handed off,
   *  not cancelled) first, then the waiting ones. Positions refer to this list. */
  upcoming(): RequestEntry[] {
    return this.items.filter((e) => e.cancelledAt === undefined);
  }

  /** Check the rules and append. `currentUri` rejects requesting what plays now. */
  add(track: SpotifyTrack, requestedBy: string, rules: QueueRules, now: number, currentUri = ''): AddResult {
    const userKey = requestedBy.trim().toLowerCase();
    const upcoming = this.upcoming();
    if (rules.maxQueueLength && upcoming.length >= rules.maxQueueLength) return { ok: false, reason: 'queue_full' };
    if (rules.maxPerUser && userKey && upcoming.filter((e) => e.userKey === userKey).length >= rules.maxPerUser)
      return { ok: false, reason: 'user_limit' };
    if (rules.maxLengthSec && track.duration_ms > rules.maxLengthSec * 1000) return { ok: false, reason: 'too_long' };
    if (rules.blockExplicit && track.explicit) return { ok: false, reason: 'explicit' };
    if (rules.blocklist.some((b) => blockKeyMatches(track, b))) return { ok: false, reason: 'blocked' };
    if (track.uri === currentUri || this.items.some((e) => e.trackUri === track.uri))
      return { ok: false, reason: 'duplicate' };

    const entry: RequestEntry = {
      id: `r${now.toString(36)}${(this.seq++).toString(36)}`,
      trackUri: track.uri,
      trackId: track.id,
      title: track.name,
      artist: artistLine(track),
      artistUris: track.artists.map((a) => a.uri),
      durationMs: track.duration_ms,
      explicit: track.explicit,
      requestedBy: requestedBy.trim(),
      userKey,
      requestedAt: now,
    };
    this.items.push(entry);
    this.changed();
    return { ok: true, entry, position: this.upcoming().length };
  }

  /** `!wrongsong`: the user's most recent request — removed while waiting,
   *  cancelled once handed off. */
  removeLastOf(user: string, now = Date.now()): RequestEntry | undefined {
    const key = user.trim().toLowerCase();
    for (let i = this.items.length - 1; i >= 0; i--) {
      const e = this.items[i]!;
      if (e.userKey === key && e.cancelledAt === undefined) return this.removeId(e.id, now);
    }
    return undefined;
  }

  /** 1-based position in `upcoming()` (what `!queue` shows). */
  removePosition(position: number, now = Date.now()): RequestEntry | undefined {
    const target = this.upcoming()[position - 1];
    return target ? this.removeId(target.id, now) : undefined;
  }

  /** Remove a waiting request, or cancel a handed-off one. */
  removeId(id: string, now = Date.now()): RequestEntry | undefined {
    const i = this.items.findIndex((e) => e.id === id && e.cancelledAt === undefined);
    if (i < 0) return undefined;
    const e = this.items[i]!;
    if (e.handedOffAt === undefined) return this.removeAt(i);
    e.cancelledAt = now;
    this.changed();
    return e;
  }

  /** Reorder a waiting request (position among waiting requests). */
  move(id: string, toPosition: number): boolean {
    const pending = this.pending();
    const from = pending.findIndex((e) => e.id === id);
    if (from < 0) return false;
    const [e] = pending.splice(from, 1);
    pending.splice(Math.max(0, Math.min(pending.length, toPosition - 1)), 0, e!);
    this.items = [...this.handedOff(), ...pending];
    this.changed();
    return true;
  }

  /** Remove every waiting request and cancel the locked-in one. Returns how many. */
  clear(now = Date.now()): number {
    const upcoming = this.upcoming();
    for (const e of upcoming) if (e.handedOffAt !== undefined) e.cancelledAt = now;
    this.items = this.items.filter((e) => e.handedOffAt !== undefined);
    if (upcoming.length) this.changed();
    return upcoming.length;
  }

  /** The request to hand to Spotify now: the first waiting one, while no
   *  live (uncancelled) request is handed off. */
  nextToHandOff(): RequestEntry | undefined {
    if (this.items.some((e) => e.handedOffAt !== undefined && e.cancelledAt === undefined)) return undefined;
    return this.pending()[0];
  }

  markHandedOff(id: string, now: number, expectedBy?: number): void {
    const i = this.items.findIndex((x) => x.id === id && x.handedOffAt === undefined);
    if (i < 0) return;
    const [e] = this.items.splice(i, 1);
    e!.handedOffAt = now;
    if (expectedBy !== undefined) e!.expectedBy = expectedBy;
    // Keep handed-off entries in Spotify's order, ahead of the waiting ones.
    this.items.splice(this.handedOff().length, 0, e!);
    this.changed();
  }

  /** Sum of the durations of everything handed off (Spotify plays them first). */
  handedOffDurationMs(): number {
    return this.handedOff().reduce((n, e) => n + e.durationMs, 0);
  }

  /** The playing track changed to `uri`. If it is a handed-off request, that
   *  entry leaves the list (`cancelled` says to skip it), and handed-off
   *  entries queued before it are dropped — Spotify plays its queue in order,
   *  so they were skipped or removed there. */
  onTrackChanged(uri: string): { entry: RequestEntry; cancelled: boolean } | undefined {
    const handed = this.handedOff();
    const i = handed.findIndex((e) => e.trackUri === uri);
    if (i < 0) return undefined;
    const entry = handed[i]!;
    const gone = new Set(handed.slice(0, i + 1));
    this.items = this.items.filter((e) => !gone.has(e));
    this.changed();
    return { entry, cancelled: entry.cancelledAt !== undefined };
  }

  /** Drop handed-off entries Spotify no longer has (cleared or removed in the
   *  Spotify app). `present` are the URIs in Spotify's queue reply. */
  keepOnly(present: ReadonlySet<string>): number {
    const before = this.items.length;
    this.items = this.items.filter((e) => e.handedOffAt === undefined || present.has(e.trackUri));
    const n = before - this.items.length;
    if (n) this.changed();
    return n;
  }

  /** Fallback when Spotify's queue cannot be read: drop handed-off entries
   *  past their expected start. */
  dropExpired(now: number): number {
    const before = this.items.length;
    this.items = this.items.filter(
      (e) => e.handedOffAt === undefined || now <= (e.expectedBy ?? e.handedOffAt + LEGACY_STALE_MS)
    );
    const n = before - this.items.length;
    if (n) this.changed();
    return n;
  }

  /** The next handed-off entry to come up is a cancelled one (poll faster to skip it). */
  cancelledIsNext(): boolean {
    return this.handedOff()[0]?.cancelledAt !== undefined;
  }

  private removeAt(i: number): RequestEntry {
    const [e] = this.items.splice(i, 1);
    this.changed();
    return e!;
  }

  private changed() {
    this.onChange(this.items);
  }
}
