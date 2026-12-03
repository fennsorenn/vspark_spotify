import type { RejectReason } from './requestQueue.js';

export type RejectMessages = Partial<Record<RejectReason, string>>;

/** Default chat replies (English); the Action form lets the streamer edit them. */
export const DEFAULT_REPLIES = {
  queued: '@${user} queued "${title}" by ${artist} (#${position})',
  rejected: {
    empty: '@${user} usage: !sr <song name or Spotify link>',
    unsupported: '@${user} only Spotify links or a song name, please',
    not_found: '@${user} no song found for "${query}"',
    user_limit: '@${user} you already have the maximum number of requests in the queue',
    queue_full: '@${user} the request queue is full',
    too_long: '@${user} "${title}" is too long',
    explicit: '@${user} explicit songs are not allowed',
    blocked: '@${user} that song is not allowed',
    duplicate: '@${user} "${title}" is already playing or queued',
    error: '@${user} could not add the song (${message})',
  } satisfies Record<RejectReason, string>,
};

/** Fill `${name}` placeholders. Unknown names become ''. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\$\{(\w+)\}/g, (_, k: string) => (values[k] === undefined ? '' : String(values[k])));
}
