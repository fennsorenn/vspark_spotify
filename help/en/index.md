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

Requests wait in vspark's own queue, and the next one is always already handed
to Spotify, so it plays straight after the current song. Spotify cannot remove
songs from its queue, so only one request is handed over at a time; the others
can be removed or reordered freely.

If the request that is already in Spotify's queue is removed (`!wrongsong`, a
mod, or clearing the requests), vspark skips it the moment it starts — you may
hear it for about a second — and the request after it plays instead. If you
clear or edit Spotify's queue in the Spotify app, vspark notices at the next
song change and hands over the next request.

Rules you can set: requests per viewer, maximum song length, queue length,
explicit songs, a blocklist, a cooldown for everyone and one per viewer, and who
may use the command.

## Chat commands {#chat-commands}

Each command is its own action — add the ones you want from the **Spotify** tab
in the action drawer:

| Action | Command (default) | What it does |
|---|---|---|
| **Current song** | `!song` | Replies with the current song |
| **Wrong song** | `!wrongsong` | Removes the viewer's last request |
| **Remove request** | `!srremove 3` | Removes request number 3 (mods) |
| **Show queue** | `!queue` | Lists the next requests |
| **Skip song** | `!skip` | Skips the current song (mods) |

## Troubleshooting {#troubleshooting}

- **"Spotify Premium is required"** — playback control needs Premium.
- **"Spotify is not playing on any device"** — open Spotify and start playing
  once, then try again.
- **Account shows "Needs reauth"** — click **Reconnect** in Accounts.
