import type { BackendSdk, Emitter, SignalEvent, SignalNodeClass } from '@vspark/plugin-sdk';
import { playlistIdOf, SpotifyApiError, type SpotifyClient } from '../../core/client.js';
import type { PlaybackEvent } from '../../core/monitor.js';
import { DEFAULT_REPLIES, fill, type RejectMessages } from '../../core/reply.js';
import { normalizeRules } from '../../core/requestQueue.js';
import { fromPayload } from '../../core/parse.js';
import type { NowPlaying } from '../../core/types.js';
import { K, PROVIDER } from '../../shared/ids.js';
import type { SpotifyService } from '../service.js';

export interface NodeEnv {
  service(projectId: string): SpotifyService | undefined;
}

const COLOR = '#1db954';
const TAGS = ['spotify'];

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function errorText(e: unknown): string {
  if (e instanceof SpotifyApiError) {
    if (e.premiumRequired) return 'Spotify Premium is required for playback control';
    if (e.noActiveDevice) return 'Spotify is not playing on any device';
  }
  return (e as Error)?.message ?? String(e);
}

/** Creates every node class. Classes are built here because the decorators and
 *  base class come from the injected SDK. */
export function createNodes(sdk: BackendSdk, env: NodeEnv): SignalNodeClass[] {
  const { Node, SignalNode, eventIn, eventOut, valueIn, valueOut } = sdk.signal;

  /** Base for nodes that act on the project's Spotify service. */
  abstract class SpotifyNode extends Node {
    protected service(): SpotifyService | undefined {
      const pid = str(this.config._projectId);
      return pid ? env.service(pid) : undefined;
    }
    protected client(): SpotifyClient | undefined {
      return this.service()?.client();
    }
  }

  // ── Now playing (value + events) ──────────────────────────────────────────

  @SignalNode({
    label: 'Spotify: Now Playing',
    description: 'The current Spotify track. "changed" fires on a new track, "stateChanged" on play / pause.',
    tags: TAGS,
    color: COLOR,
    accountProvider: PROVIDER,
  })
  class SpotifyNowPlayingNode extends SpotifyNode {
    static readonly kind = K.nowPlaying;
    @eventOut('changed', 'Trigger') changed!: Emitter<void>;
    @eventOut('stateChanged', 'Trigger') stateChanged!: Emitter<void>;
    private np = (): NowPlaying | null => this.service()?.nowPlaying ?? null;
    @valueOut('title', 'String') title = () => this.np()?.title ?? '';
    @valueOut('artist', 'String') artist = () => this.np()?.artist ?? '';
    @valueOut('album', 'String') album = () => this.np()?.album ?? '';
    @valueOut('coverUrl', 'String') coverUrl = () => this.np()?.coverUrl ?? '';
    @valueOut('trackUrl', 'String') trackUrl = () => this.np()?.trackUrl ?? '';
    @valueOut('durationMs', 'Float') durationMs = () => this.np()?.durationMs ?? 0;
    @valueOut('isPlaying', 'Bool') isPlaying = () => this.np()?.isPlaying ?? false;
    @valueOut('requestedBy', 'String') requestedBy = () => this.np()?.requestedBy ?? '';
    @valueOut('data', 'Any') data = () => this.np() ?? {};

    /** Entry point for the service's routed events. */
    @eventIn('event', 'Any')
    onEvent(ev: SignalEvent<PlaybackEvent>): void {
      if (ev?.payload?.type === 'track_changed') this.changed.emit(undefined);
      else if (ev?.payload?.type === 'state_changed') this.stateChanged.emit(undefined);
    }

    protected override onBind(): void {
      this.service()?.poke();
    }
  }

  // ── Simple controls ───────────────────────────────────────────────────────

  function control(kind: string, label: string, description: string, run: (c: SpotifyClient, svc: SpotifyService) => Promise<unknown>) {
    @SignalNode({ label, description, tags: TAGS, color: COLOR, accountProvider: PROVIDER })
    class ControlNode extends SpotifyNode {
      static readonly kind = kind;
      @eventOut('done', 'Trigger') done!: Emitter<void>;
      @eventOut('failed', 'Trigger') failed!: Emitter<void>;
      @valueOut('error', 'String') error = () => this.getState<string>() ?? '';

      @eventIn('fire', 'Trigger')
      onFire(): void {
        const svc = this.service();
        const c = svc?.client();
        if (!svc || !c) return this.fail('no Spotify account connected');
        run(c, svc).then(
          () => {
            this.setState('');
            this.service()?.poke();
            this.done.emit(undefined);
          },
          (e) => this.fail(errorText(e))
        );
      }
      private fail(msg: string) {
        this.setState(msg);
        this.failed.emit(undefined);
      }
    }
    return ControlNode;
  }

  const Play = control(K.play, 'Spotify: Play', 'Resumes playback.', (c) => c.play());
  const Pause = control(K.pause, 'Spotify: Pause', 'Pauses playback.', (c) => c.pause());
  const Next = control(K.next, 'Spotify: Next', 'Skips to the next track (ignores the request queue — use "Spotify: Skip (requests)" for that).', (c) => c.next());
  const Previous = control(K.previous, 'Spotify: Previous', 'Goes back to the previous track.', (c) => c.previous());
  const Toggle = control(K.toggle, 'Spotify: Play / Pause', 'Toggles playback.', async (c) => {
    const p = await c.player();
    return p?.is_playing ? c.pause() : c.play();
  });
  const Like = control(K.like, 'Spotify: Like', 'Saves the current track to Liked Songs.', async (c) => {
    const p = await c.player();
    if (p?.item) await c.saveTrack(p.item.id);
  });

  // Nodes with extra inputs are written out in full rather than subclassing a
  // decorated class: how the host harvests inherited port metadata is not
  // something this plugin should rely on.

  /** Shared fire handling for control nodes with extra inputs. */
  function runControl(
    n: SpotifyNode & { done: Emitter<void>; failed: Emitter<void> },
    setError: (msg: string) => void,
    run: (c: SpotifyClient) => Promise<unknown>
  ) {
    const svc = (n as unknown as { service(): SpotifyService | undefined }).service();
    const c = svc?.client();
    if (!c) {
      setError('no Spotify account connected');
      return n.failed.emit(undefined);
    }
    run(c).then(
      () => {
        setError('');
        svc?.poke();
        n.done.emit(undefined);
      },
      (e) => {
        setError(errorText(e));
        n.failed.emit(undefined);
      }
    );
  }

  @SignalNode({ label: 'Spotify: Set Volume', description: 'Sets the volume (0–100), or changes it by "step" when step is not 0.', tags: TAGS, color: COLOR, accountProvider: PROVIDER })
  class SetVolume extends SpotifyNode {
    static readonly kind = K.volume;
    @valueIn('volume', 'Float') volume!: () => number | undefined;
    @valueIn('step', 'Float') step!: () => number | undefined;
    @eventOut('done', 'Trigger') done!: Emitter<void>;
    @eventOut('failed', 'Trigger') failed!: Emitter<void>;
    @valueOut('error', 'String') error = () => this.getState<string>() ?? '';

    @eventIn('fire', 'Trigger')
    onFire(): void {
      const step = num(this.step() ?? this.config.step, 0);
      const volume = num(this.volume() ?? this.config.volume, 50);
      runControl(this, (m) => this.setState(m), async (c) => {
        if (!step) return c.setVolume(volume);
        const p = await c.player();
        return c.setVolume((p?.device?.volume_percent ?? 50) + step);
      });
    }
  }

  function playlistRun(remove: boolean, playlist: unknown, trackUri: unknown) {
    return async (c: SpotifyClient) => {
      const id = playlistIdOf(playlist);
      if (!id) throw new Error('no playlist set');
      const uri = str(trackUri) || ((await c.player())?.item?.uri ?? '');
      if (!uri) throw new Error('nothing is playing');
      return remove ? c.removeFromPlaylist(id, uri) : c.addToPlaylist(id, uri);
    };
  }

  @SignalNode({ label: 'Spotify: Add to Playlist', description: 'Adds a track (default: the current one) to a playlist (id, URI or link).', tags: TAGS, color: COLOR, accountProvider: PROVIDER })
  class PlaylistAdd extends SpotifyNode {
    static readonly kind = K.playlistAdd;
    @valueIn('playlist', 'String') playlist!: () => string | undefined;
    @valueIn('trackUri', 'String') trackUri!: () => string | undefined;
    @eventOut('done', 'Trigger') done!: Emitter<void>;
    @eventOut('failed', 'Trigger') failed!: Emitter<void>;
    @valueOut('error', 'String') error = () => this.getState<string>() ?? '';
    @eventIn('fire', 'Trigger')
    onFire(): void {
      runControl(this, (m) => this.setState(m), playlistRun(false, this.playlist() ?? this.config.playlist, this.trackUri() ?? this.config.trackUri));
    }
  }

  @SignalNode({ label: 'Spotify: Remove from Playlist', description: 'Removes a track (default: the current one) from a playlist.', tags: TAGS, color: COLOR, accountProvider: PROVIDER })
  class PlaylistRemove extends SpotifyNode {
    static readonly kind = K.playlistRemove;
    @valueIn('playlist', 'String') playlist!: () => string | undefined;
    @valueIn('trackUri', 'String') trackUri!: () => string | undefined;
    @eventOut('done', 'Trigger') done!: Emitter<void>;
    @eventOut('failed', 'Trigger') failed!: Emitter<void>;
    @valueOut('error', 'String') error = () => this.getState<string>() ?? '';
    @eventIn('fire', 'Trigger')
    onFire(): void {
      runControl(this, (m) => this.setState(m), playlistRun(true, this.playlist() ?? this.config.playlist, this.trackUri() ?? this.config.trackUri));
    }
  }

  // ── Search ────────────────────────────────────────────────────────────────

  @SignalNode({ label: 'Spotify: Search', description: 'Finds the best matching track for a text.', tags: TAGS, color: COLOR, accountProvider: PROVIDER })
  class Search extends SpotifyNode {
    static readonly kind = K.search;
    @valueIn('query', 'String') query!: () => string | undefined;
    @eventOut('found', 'Trigger') found!: Emitter<void>;
    @eventOut('notFound', 'Trigger') notFound!: Emitter<void>;
    private res = () => this.getState<{ uri: string; title: string; artist: string }>() ?? { uri: '', title: '', artist: '' };
    @valueOut('trackUri', 'String') trackUri = () => this.res().uri;
    @valueOut('title', 'String') title = () => this.res().title;
    @valueOut('artist', 'String') artist = () => this.res().artist;

    @eventIn('fire', 'Trigger')
    onFire(): void {
      const c = this.client();
      const q = str(this.query() ?? this.config.query).trim();
      if (!c || !q) return this.notFound.emit(undefined);
      c.searchTrack(q).then(
        (t) => {
          if (!t) return this.notFound.emit(undefined);
          this.setState({ uri: t.uri, title: t.name, artist: t.artists.map((a) => a.name).join(', ') });
          this.found.emit(undefined);
        },
        () => this.notFound.emit(undefined)
      );
    }
  }

  // ── Managed request queue ─────────────────────────────────────────────────

  interface ReplyState {
    reply: string;
    title: string;
    artist: string;
    position: number;
    reason: string;
  }

  @SignalNode({
    label: 'Spotify: Add Request',
    description: 'Adds a song request (Spotify link, URI or search text) to the managed queue, checking the request rules. "replied" fires with the chat reply either way.',
    tags: TAGS,
    color: COLOR,
    accountProvider: PROVIDER,
  })
  class RequestAdd extends SpotifyNode {
    static readonly kind = K.requestAdd;
    @valueIn('query', 'String') query!: () => string | undefined;
    @valueIn('user', 'String') user!: () => string | undefined;
    /** A named trigger's payload: a string, or a record with message / displayName. */
    @valueIn('payload', 'Any') payload!: () => unknown;
    @valueIn('maxPerUser', 'Float') maxPerUser!: () => number | undefined;
    @valueIn('maxLengthSec', 'Float') maxLengthSec!: () => number | undefined;
    @valueIn('maxQueueLength', 'Float') maxQueueLength!: () => number | undefined;
    @valueIn('blockExplicit', 'Bool') blockExplicit!: () => boolean | undefined;
    @valueIn('blocklist', 'String') blocklist!: () => string | undefined;
    @valueIn('replyQueued', 'String') replyQueued!: () => string | undefined;
    @valueIn('replyRejected', 'Any') replyRejected!: () => unknown;

    @eventOut('queued', 'Trigger') queued!: Emitter<void>;
    @eventOut('rejected', 'Trigger') rejected!: Emitter<void>;
    @eventOut('replied', 'Trigger') replied!: Emitter<void>;
    private st = (): ReplyState => this.getState<ReplyState>() ?? { reply: '', title: '', artist: '', position: 0, reason: '' };
    @valueOut('reply', 'String') reply = () => this.st().reply;
    @valueOut('title', 'String') title = () => this.st().title;
    @valueOut('artist', 'String') artist = () => this.st().artist;
    @valueOut('position', 'Float') position = () => this.st().position;
    @valueOut('reason', 'String') reason = () => this.st().reason;

    private v(port: string): unknown {
      return this.input(port) ?? this.config[port];
    }

    @eventIn('fire', 'Trigger')
    onFire(): void {
      const svc = this.service();
      const fromP = fromPayload(this.v('payload'));
      const query = str(this.v('query')) || fromP.query;
      const user = str(this.v('user')) || fromP.user;
      const rules = normalizeRules({
        maxPerUser: this.v('maxPerUser'),
        maxLengthSec: this.v('maxLengthSec'),
        maxQueueLength: this.v('maxQueueLength'),
        blockExplicit: this.v('blockExplicit'),
        blocklist: this.v('blocklist'),
      });
      const done = (state: ReplyState, ok: boolean) => {
        this.setState(state);
        (ok ? this.queued : this.rejected).emit(undefined);
        if (state.reply) this.replied.emit(undefined);
      };
      if (!svc) return done({ reply: '', title: '', artist: '', position: 0, reason: 'error' }, false);
      void svc.request(query, user, rules).then((r) => {
        const values = {
          user,
          query,
          title: r.track?.name ?? '',
          artist: r.track?.artists.map((a) => a.name).join(', ') ?? '',
          position: r.ok ? r.position : 0,
          message: r.ok ? '' : (r.message ?? ''),
        };
        if (r.ok) {
          const tpl = str(this.v('replyQueued')) || DEFAULT_REPLIES.queued;
          done({ reply: fill(tpl, values), title: values.title, artist: values.artist, position: r.position, reason: '' }, true);
        } else {
          const custom = (this.v('replyRejected') ?? {}) as RejectMessages;
          const tpl = str(custom[r.reason]) || DEFAULT_REPLIES.rejected[r.reason];
          done({ reply: fill(tpl, values), title: values.title, artist: values.artist, position: 0, reason: r.reason }, false);
        }
      });
    }
  }

  @SignalNode({
    label: 'Spotify: Remove Request',
    description: 'Removes a request that has not been handed to Spotify yet: the user\'s last one (mode "last_of_user") or the one at a position (mode "position").',
    tags: TAGS,
    color: COLOR,
  })
  class RequestRemove extends SpotifyNode {
    static readonly kind = K.requestRemove;
    @valueIn('mode', 'String') mode!: () => string | undefined;
    @valueIn('user', 'String') user!: () => string | undefined;
    /** A number, or text holding one (a chat command's arguments). */
    @valueIn('position', 'Any') position!: () => unknown;
    @valueIn('replyRemoved', 'String') replyRemoved!: () => string | undefined;
    @valueIn('replyNotFound', 'String') replyNotFound!: () => string | undefined;
    @eventOut('removed', 'Trigger') removed!: Emitter<void>;
    @eventOut('notFound', 'Trigger') notFound!: Emitter<void>;
    @eventOut('replied', 'Trigger') replied!: Emitter<void>;
    @valueOut('reply', 'String') reply = () => this.getState<string>() ?? '';

    @eventIn('fire', 'Trigger')
    onFire(): void {
      const q = this.service()?.queue;
      const mode = str(this.mode() ?? this.config.mode) || 'last_of_user';
      const user = str(this.user() ?? this.config.user);
      const pos = Number(this.position() ?? this.config.position);
      const e = !q ? undefined : mode === 'position' ? q.removePosition(pos) : q.removeLastOf(user);
      const values = {
        user,
        title: e?.title ?? '',
        artist: e?.artist ?? '',
        requestedBy: e?.requestedBy ?? '',
        position: Number.isFinite(pos) ? pos : '',
      };
      const tpl = e
        ? str(this.replyRemoved() ?? this.config.replyRemoved) || '@${user} removed "${title}"'
        : str(this.replyNotFound() ?? this.config.replyNotFound) || '@${user} nothing to remove';
      this.setState(fill(tpl, values));
      (e ? this.removed : this.notFound).emit(undefined);
      this.replied.emit(undefined);
    }
  }

  const RequestSkip = control(K.requestSkip, 'Spotify: Skip (requests)', 'Skips the current track; the next song request (normally already in Spotify\'s queue) plays next.', (_c, svc) => svc.skip());

  @SignalNode({ label: 'Spotify: Clear Requests', description: 'Removes every waiting song request; the one already handed to Spotify is skipped when it comes up.', tags: TAGS, color: COLOR })
  class RequestClear extends SpotifyNode {
    static readonly kind = K.requestClear;
    @eventOut('done', 'Trigger') done!: Emitter<void>;
    @valueOut('removed', 'Float') removed = () => this.getState<number>() ?? 0;
    @eventIn('fire', 'Trigger')
    onFire(): void {
      this.setState(this.service()?.queue.clear() ?? 0);
      this.done.emit(undefined);
    }
  }

  @SignalNode({ label: 'Spotify: Request Queue', description: 'The pending song requests. "summary" is a one-line list for chat replies (first "limit" entries).', tags: TAGS, color: COLOR })
  class Queue extends SpotifyNode {
    static readonly kind = K.queue;
    @valueIn('limit', 'Float') limit!: () => number | undefined;
    /** The locked-in request (already in Spotify's queue) first, then waiting ones. */
    private pending = () => this.service()?.queue.upcoming() ?? [];
    @valueOut('count', 'Float') count = () => this.pending().length;
    @valueOut('next', 'String') next = () => {
      const e = this.pending()[0];
      return e ? `${e.title} — ${e.artist}` : '';
    };
    @valueOut('summary', 'String') summary = () =>
      this.pending()
        .slice(0, Math.max(1, num(this.limit() ?? this.config.limit, 5)))
        .map((e, i) => `${i + 1}. ${e.title} — ${e.artist} (${e.requestedBy})`)
        .join(' | ');
    @valueOut('data', 'Any') data = () => ({ count: this.count(), next: this.next(), summary: this.summary() });
  }

  return [
    SpotifyNowPlayingNode,
    Play,
    Pause,
    Toggle,
    Next,
    Previous,
    SetVolume,
    Like,
    PlaylistAdd,
    PlaylistRemove,
    Search,
    RequestAdd,
    RequestRemove,
    RequestSkip,
    RequestClear,
    Queue,
  ];
}
