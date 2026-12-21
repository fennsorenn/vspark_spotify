/** The subset of Spotify Web API shapes the plugin reads. */
export interface SpotifyImage {
  url: string;
  width: number | null;
  height: number | null;
}

export interface SpotifyArtist {
  id?: string;
  uri: string;
  name: string;
}

export interface SpotifyTrack {
  id: string;
  uri: string;
  name: string;
  duration_ms: number;
  explicit: boolean;
  artists: SpotifyArtist[];
  album: { name: string; images: SpotifyImage[] };
  external_urls?: { spotify?: string };
  type?: string;
}

export interface SpotifyPlayer {
  is_playing: boolean;
  progress_ms: number | null;
  item: SpotifyTrack | null;
  currently_playing_type?: string;
  device?: { id: string | null; name: string; volume_percent: number | null } | null;
}

export interface SpotifyUser {
  id: string;
  display_name: string | null;
  product?: string;
}

/** What vspark publishes and nodes expose. */
export interface NowPlaying {
  trackUri: string;
  title: string;
  artist: string;
  artists: string[];
  album: string;
  coverUrl: string;
  coverUrlSmall: string;
  trackUrl: string;
  durationMs: number;
  progressMs: number;
  /** Epoch ms at which the track would have started at the current position. */
  startedAt: number;
  isPlaying: boolean;
  explicit: boolean;
  /** Chatter who requested it (managed queue), else ''. */
  requestedBy: string;
  /** The track's Spotify Code as 23 bar heights (0–7), once known. */
  code?: number[];
}
