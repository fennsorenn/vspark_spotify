import { artistLine } from './track.js';
import type { SpotifyTrack } from './types.js';

/**
 * The managed request queue (decided: user, 2026-11-26).
 *
 * Spotify's own queue cannot be edited except by appending, so requests wait
 * here and only the next one is handed to Spotify shortly before the current
 * track ends. Until then a request can be removed or reordered.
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
}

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
    this.items = [...initial];
  }

  /** Pending (not yet handed off) first, in play order. */
  list(): readonly RequestEntry[] {
    return this.items;
  }

  pending(): RequestEntry[] {
    return this.items.filter((e) => e.handedOffAt === undefined);
  }

  /** Check the rules and append. `currentUri` rejects requesting what plays now. */
  add(track: SpotifyTrack, requestedBy: string, rules: QueueRules, now: number, currentUri = ''): AddResult {
    const userKey = requestedBy.trim().toLowerCase();
    const pending = this.pending();
    if (rules.maxQueueLength && pending.length >= rules.maxQueueLength) return { ok: false, reason: 'queue_full' };
    if (rules.maxPerUser && userKey && pending.filter((e) => e.userKey === userKey).length >= rules.maxPerUser)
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
    return { ok: true, entry, position: this.pending().length };
  }

  /** `!wrongsong`: the user's most recent request that is still removable. */
  removeLastOf(user: string): RequestEntry | undefined {
    const key = user.trim().toLowerCase();
    for (let i = this.items.length - 1; i >= 0; i--) {
      const e = this.items[i]!;
      if (e.userKey === key && e.handedOffAt === undefined) return this.removeAt(i);
    }
    return undefined;
  }

  /** 1-based position among pending requests (what `!queue` shows). */
  removePosition(position: number): RequestEntry | undefined {
    const target = this.pending()[position - 1];
    return target ? this.removeId(target.id) : undefined;
  }

  removeId(id: string): RequestEntry | undefined {
    const i = this.items.findIndex((e) => e.id === id && e.handedOffAt === undefined);
    return i >= 0 ? this.removeAt(i) : undefined;
  }

  move(id: string, toPosition: number): boolean {
    const pending = this.pending();
    const from = pending.findIndex((e) => e.id === id);
    if (from < 0) return false;
    const [e] = pending.splice(from, 1);
    pending.splice(Math.max(0, Math.min(pending.length, toPosition - 1)), 0, e!);
    this.items = [...this.items.filter((x) => x.handedOffAt !== undefined), ...pending];
    this.changed();
    return true;
  }

  clear(): number {
    const n = this.pending().length;
    this.items = this.items.filter((e) => e.handedOffAt !== undefined);
    if (n) this.changed();
    return n;
  }

  /** The request to push to Spotify now, if any. Only one is handed off at a time. */
  nextToHandOff(): RequestEntry | undefined {
    if (this.items.some((e) => e.handedOffAt !== undefined)) return undefined;
    return this.items[0];
  }

  markHandedOff(id: string, now: number): void {
    const e = this.items.find((x) => x.id === id);
    if (e && e.handedOffAt === undefined) {
      e.handedOffAt = now;
      this.changed();
    }
  }

  /** The track changed: if it is a handed-off request, it is now playing and
   *  leaves the list. Returns the entry so the requester can be shown. A
   *  handed-off entry that has not played within `staleMs` is dropped (the
   *  streamer switched context; it may still be in Spotify's queue). */
  onTrackStarted(uri: string, now: number, staleMs = 30 * 60_000): RequestEntry | undefined {
    const i = this.items.findIndex((e) => e.handedOffAt !== undefined && e.trackUri === uri);
    const started = i >= 0 ? this.items.splice(i, 1)[0] : undefined;
    const before = this.items.length;
    this.items = this.items.filter((e) => e.handedOffAt === undefined || now - e.handedOffAt < staleMs);
    if (started || this.items.length !== before) this.changed();
    return started;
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

/** Whether to push the next request now: the current track ends within
 *  `leadMs`, and nothing is already handed off. */
export function shouldHandOff(remaining: number, leadMs: number, queue: RequestQueue): RequestEntry | undefined {
  if (remaining > leadMs) return undefined;
  return queue.nextToHandOff();
}
