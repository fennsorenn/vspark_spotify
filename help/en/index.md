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

Each layer has a **Template** setting with several looks: now playing as a
card, a slim bar or text only; the cover square, framed or as a spinning
record; the title on one line, on two lines or as a pill; the requests as a
numbered list, as cards or only the next song. Your colours and font stay when
you switch. **Edit code** lets you change the template and CSS yourself (see
the vspark help on widgets for details).

## Controlling playback {#control}

Spotify adds **steps** to the action drawer (**Steps** → **Spotify**): play /
pause, next, previous, volume, like, add to playlist, skip and clear requests.
Combine them with any trigger — a hotkey, a chat command, a channel point
reward, a named trigger. In graphs, the same is available as **Spotify** nodes.

## Song requests {#requests}

Add the ready-made action **Song requests (!sr)** (drawer: **Actions** →
**Spotify**) — viewers type `!sr song name` or paste a Spotify link. For
channel points, add **Song request reward** and enter the reward's name; the
viewer's text is the song. The **Song request** step works with any trigger.
Its *Song* is written with placeholders for what the trigger provides:
`${message}` by default, a fixed song on a hotkey, or `${payload.song}` for a
named trigger sent with a `song` field. *Viewer* works the same way (`${user}`
by default).

Requests wait in vspark's own queue, and the next one is always already handed
to Spotify, so it plays straight after the current song. Spotify cannot remove
songs from its queue, so only one request is handed over at a time; the others
can be removed or reordered freely.

If the request that is already in Spotify's queue is removed (`!wrongsong`, a
mod, or clearing the requests), vspark skips it the moment it starts — you may
hear it for about a second — and the request after it plays instead. If you
clear or edit Spotify's queue in the Spotify app, vspark notices at the next
song change and hands over the next request.

Rules of the step: requests per viewer, maximum song length, queue length,
explicit songs and a blocklist. Who may use the command and the cooldowns (for
everyone, per viewer) are the action's options. The ready-made actions start
with no cooldown for everyone, so one viewer's request never blocks another's.

## Chat commands {#chat-commands}

Each command is its own ready-made action — add the ones you want from the
**Spotify** tab in the action drawer. Each is a chat command trigger with a
Spotify step, so you can rename the command or swap the trigger (a hotkey for
*Skip song*, say):

| Action | Command (default) | What it does |
|---|---|---|
| **Current song** | `!song` | Replies with the current song |
| **Wrong song** | `!wrongsong` | Removes the viewer's last request |
| **Remove request** | `!srremove 3` | Removes request number 3 (mods) |
| **Show queue** | `!queue` | Lists the next requests |
| **Skip song** | `!skip` | Skips the current song (mods) |

Actions from earlier Spotify versions are converted when vspark starts; the
former all-in-one **Spotify chat command** action is removed — add the
commands you used again.

## Troubleshooting {#troubleshooting}

- **"Spotify Premium is required"** — playback control needs Premium.
- **"Spotify is not playing on any device"** — open Spotify and start playing
  once, then try again.
- **Account shows "Needs reauth"** — click **Reconnect** in Accounts.
