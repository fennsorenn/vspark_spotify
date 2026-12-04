# vspark_spotify

Spotify plugin for [vspark](https://github.com/fennsorenn/vspark):

- **Account** — connect a Spotify account per project (Authorization Code with
  PKCE; each streamer registers their own Spotify app, no client secret).
- **Layers** — *Now playing* (cover, title, artist, progress, requester),
  *Song cover*, *Song title*, *Song requests*. Feed-layer composites, so they
  work in the editor, the output window, OBS and for remote peers.
- **Actions** (plugin API 2: trigger → steps) — Spotify steps for any trigger:
  playback controls, **Song request**, and one step per queue command —
  **Current song**, **Wrong song**, **Remove request**, **Show queue**, **Skip
  song**. Ready-made actions: `!sr`, a channel-point song request, `!song`,
  `!wrongsong`, `!srremove`, `!queue`, `!skip`. Actions of earlier versions are
  converted at startup (the former all-in-one chat command is dropped).
- **Nodes** — now playing (values + change events), play / pause / toggle / next
  / previous / volume / like, search, playlist add / remove, and the request
  queue (add, remove, skip, clear, list).
- **Managed request queue** — requests wait in vspark and exactly one is kept
  handed off to Spotify ahead ("one song ahead"; Spotify's queue can only be
  read and appended to). Removing that one cancels it: it is skipped when it
  comes up. Handed-off requests missing from Spotify's queue (cleared in the
  Spotify app) are dropped at the next track change. Rules: per-user limit, max
  song length, queue length, explicit filter, blocklist; global and per-user
  cooldowns.

Design: vspark `dev-notes/plans/spotify-plugin.md`.

> **Status: draft, runs on vspark's plugin host** (plugin-system phases 1–4, plus the
> `<Progress>` feed helper). Load it for development with config.json
> `plugins.dev: ["/path/to/vspark_spotify/dist"]`, or release it and add it to
> vspark's `plugins/registry.json`. Not yet run against the live Spotify API.

## Layout

```
src/core/      SDK-independent logic (unit-tested): API client, track mapping,
               query parsing, playback diff + poll cadence, managed queue, replies
src/backend/   activate(): account provider, per-project SpotifyService, nodes
src/shared/    step types, action presets, legacy converters, composite types + feed templates
locales/       en, de
help/          en, de
test/          Vitest; test/fakeSdk.ts mirrors vspark's part builder and sinkStep
```

## To verify against the live Spotify API

Written from knowledge of the Web API, not yet run against it:

- endpoint paths for saving a track (`PUT /me/tracks`) and playlist items
  (`/playlists/{id}/tracks`) — Spotify has been renaming library / playlist
  endpoints;
- redirect URI rules (`http://127.0.0.1:<port>` allowed, `localhost` not);
- development-mode limits for apps the streamer registers;
- error `reason` values (`PREMIUM_REQUIRED`, `NO_ACTIVE_DEVICE`).

## Not in v1

- Song requests from other platforms' links (YouTube, Apple Music) — out of
  scope for now.
- Direct / playlist queue modes (managed queue only).
- "Show for N seconds after a track change" layer behaviour, 3D layer variants.
- A request-queue management panel in the editor (reorder / remove by click).

## Scripts

`pnpm lint`, `pnpm test`, `pnpm build`, `pnpm dev`, `pnpm package` — see the
template README. Release: tag `v<version>` matching `plugin.json`.
