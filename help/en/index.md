# Spotify

Show what is playing on Spotify, control playback from Actions and graphs, and
let viewers request songs.

## Connecting your account {#account}

Open **Accounts** and add **Spotify**. Spotify only lets apps talk to accounts
through an app you register yourself:

1. Go to developer.spotify.com/dashboard and create an app (any name).
2. Add the redirect URI shown in the dialog under **Redirect URIs**. It starts
   with `http://127.0.0.1:` — Spotify does not accept `localhost`.
3. Copy the **Client ID** into the dialog and click **Connect**.

Showing the current song works with any account. Playback control and song
requests need **Spotify Premium**, and Spotify must be open on a device.

Accounts belong to a project, like Twitch accounts. Each project uses one
Spotify account.

## Layers {#layers}

From the layer palette:

- **Now playing** — cover, title, artist, progress bar and who requested it.
- **Song cover** — just the album cover.
- **Song title** — just the title, optionally with the artist.
- **Song requests** — the next requests in the queue.

All of them can fade out while playback is paused (**Opacity when paused**; 0
hides them).

## Controlling playback {#control}

Any Action with a response (Hotkey, Chat keyword, Keyword combo, Redemption,
Named trigger) offers Spotify responses: play / pause, next, previous, volume,
like, add to playlist, skip and clear requests. In graphs, the same is available
as **Spotify** nodes.

## Song requests {#requests}

Add a **Song request** action. It can be started by a chat command (`!sr song
name` or a Spotify link), a channel point reward (the viewer's message is the
song) or a named trigger.

Requests wait in vspark's own queue. Shortly before the current song ends, the
next request is handed to Spotify. Until then it can still be removed — that is
why requests are not added to Spotify's queue straight away (Spotify cannot
remove songs from its queue).

Rules you can set: requests per viewer, maximum song length, queue length,
explicit songs, a blocklist, a cooldown for everyone and one per viewer, and who
may use the command.

## Chat commands {#chat-commands}

The **Spotify chat command** action covers:

| Command (default) | What it does |
|---|---|
| `!song` | Replies with the current song |
| `!wrongsong` | Removes the viewer's last request |
| `!srremove 3` | Removes request number 3 (mods) |
| `!queue` | Lists the next requests |
| `!skip` | Skips the current song (mods) |

## Troubleshooting {#troubleshooting}

- **"Spotify Premium is required"** — playback control needs Premium.
- **"Spotify is not playing on any device"** — open Spotify and start playing
  once, then try again.
- **Account shows "Needs reauth"** — click **Reconnect** in Accounts.
