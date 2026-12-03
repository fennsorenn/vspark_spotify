/** What a chatter typed after `!sr`. */
export type TrackQuery =
  | { kind: 'id'; id: string }
  | { kind: 'search'; text: string }
  | { kind: 'unsupported'; host: string }
  | { kind: 'empty' };

const ID = '([A-Za-z0-9]{22})';
const URI_RE = new RegExp(`^spotify:track:${ID}$`);
const URL_RE = new RegExp(`^https?://open\\.spotify\\.com/(?:intl-[a-z-]+/)?track/${ID}(?:[/?#].*)?$`, 'i');

/** Accepts a Spotify track URI, an open.spotify.com track link, or free text.
 *  Links to other sites are `unsupported` (other platforms are out of scope). */
export function parseTrackQuery(raw: unknown): TrackQuery {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { kind: 'empty' };
  const uri = URI_RE.exec(s);
  if (uri) return { kind: 'id', id: uri[1]! };
  const url = URL_RE.exec(s);
  if (url) return { kind: 'id', id: url[1]! };
  const link = /^https?:\/\/([^/\s]+)/i.exec(s);
  if (link) return { kind: 'unsupported', host: link[1]!.toLowerCase() };
  return { kind: 'search', text: s.slice(0, 200) };
}

/** Pull the query and requester out of a named-trigger payload (a string, or a
 *  record such as a redemption's / chat message's `data`). */
export function fromPayload(payload: unknown): { query: string; user: string } {
  if (typeof payload === 'string') return { query: payload, user: '' };
  if (payload && typeof payload === 'object') {
    const p = payload as Record<string, unknown>;
    const str = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
    return {
      query: str('query') || str('message') || str('args') || str('text'),
      user: str('displayName') || str('username') || str('user'),
    };
  }
  return { query: '', user: '' };
}
