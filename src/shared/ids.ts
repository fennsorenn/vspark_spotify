export const PLUGIN_ID = 'spotify';
/** Account provider id as the host sees it (`<pluginId>:<provider>`). */
export const PROVIDER = 'spotify:spotify';

export const K = {
  nowPlaying: 'spotify_now_playing',
  play: 'spotify_play',
  pause: 'spotify_pause',
  toggle: 'spotify_toggle',
  next: 'spotify_next',
  previous: 'spotify_previous',
  volume: 'spotify_set_volume',
  like: 'spotify_like',
  search: 'spotify_search',
  playlistAdd: 'spotify_playlist_add',
  playlistRemove: 'spotify_playlist_remove',
  requestAdd: 'spotify_request_add',
  requestRemove: 'spotify_request_remove',
  requestSkip: 'spotify_request_skip',
  requestClear: 'spotify_request_clear',
  queue: 'spotify_queue',
} as const;

/** Global data fields feed layers read (JS identifiers). */
export const FIELD = {
  nowPlaying: 'spotifyNowPlaying',
  requests: 'spotifyRequests',
} as const;

/** Node kinds whose presence in a running graph keeps the poller alive. */
export const CONSUMER_KINDS: readonly string[] = [K.nowPlaying, K.queue, K.requestAdd];

export const SCOPES = [
  // Search uses market=from_token, which reads the account's country — Spotify
  // refuses it ("Insufficient client scope") without user-read-private. Also
  // fills /me `product` (Premium is needed to add to the playback queue).
  'user-read-private',
  'user-read-playback-state',
  'user-read-currently-playing',
  'user-modify-playback-state',
  'playlist-read-private',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-library-modify',
] as const;
