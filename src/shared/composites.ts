import type { CompositeSetting, CompositeTypeDef, FeedCompositePreset, TemplatePreset } from '@vspark/plugin-sdk';
import { FIELD, PLUGIN_ID } from './ids.js';

/**
 * The Spotify layers are feed layers reading the global data fields the
 * backend publishes (`spotifyNowPlaying`, `spotifyRequests`), so they render
 * the same in the editor, the output window, OBS and for remote peers, and
 * need no logic part. Settings are live links into the layer's CSS variables.
 *
 * `<Progress>` is a feed-template helper the plugin system plan adds next to
 * `<Countdown>` (driven by startedAt / durationMs / isPlaying, so the page
 * animates progress without backend ticks).
 */

const NP = FIELD.nowPlaying;
const REQ = FIELD.requests;

const css = (
  key: string,
  cssVar: string,
  control: CompositeSetting['control'],
  group = 'look',
  extra: Partial<CompositeSetting> = {},
  themeVar?: string
): CompositeSetting => ({
  key,
  control,
  group,
  links: [{ part: 'panel', path: 'config.css', cssVar, ...(themeVar ? { themeVar } : {}) }],
  ...extra,
});

/** A look value that follows the user's theme (font, text, accent, surface,
 *  radius) in the built-in looks. */
const themed = (key: string, cssVar: string, control: CompositeSetting['control'], themeVar: string) =>
  css(key, cssVar, control, 'look', {}, themeVar);

const LOOK: CompositeSetting[] = [
  themed('font', '--sp-font', 'text', 'font'),
  css('size', '--sp-size', 'text'),
  themed('color', '--sp-color', 'color', 'text'),
  themed('accent', '--sp-accent', 'color', 'accent'),
  themed('background', '--sp-bg', 'color', 'surface'),
  themed('radius', '--sp-radius', 'text', 'radius'),
  css('pausedOpacity', '--sp-paused-opacity', 'slider', 'behaviour', { min: 0, max: 1, step: 0.05, percent: true }),
];

/** Demo cover: an inline gradient, so the demo needs no network. */
const DEMO_COVER =
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#1db954'/><stop offset='1' stop-color='#191414'/></linearGradient></defs><rect width='100' height='100' fill='url(#g)'/><circle cx='50' cy='50' r='18' fill='none' stroke='#fff' stroke-width='4' opacity='.8'/></svg>`
  );

/** Sample data for the editor's Demo data switch: a track playing for a
 *  minute and a half, and a short request queue. */
const demoFields = (): Record<string, unknown> => ({
  [NP]: {
    title: 'Midnight Drive',
    artist: 'The Demo Band',
    coverUrl: DEMO_COVER,
    requestedBy: 'PixelPanda',
    isPlaying: true,
    startedAt: Date.now() - 90_000,
    durationMs: 240_000,
    // A made-up code (it scans to nothing): 23 bar heights, 0–7.
    code: [0, 4, 1, 1, 5, 6, 1, 3, 1, 5, 1, 7, 1, 4, 3, 7, 3, 3, 2, 1, 3, 7, 0],
  },
  [REQ]: [
    { position: 1, title: 'Golden Hour', artist: 'Sunset Club', requestedBy: 'nightowl_88' },
    { position: 2, title: 'Paper Planes', artist: 'Moonbeam', requestedBy: 'captain_cozy' },
    { position: 3, title: 'Slow Motion', artist: 'Lo-Fi Friends', requestedBy: 'PixelPanda' },
  ],
});

export const songOf = (f: Record<string, unknown>) =>
  f[NP] as { title?: string; artist?: string; coverUrl?: string; isPlaying?: boolean } | null | undefined;
const songKey = (f: Record<string, unknown>) => {
  const s = songOf(f);
  return s ? `${s.title ?? ''}\u0000${s.artist ?? ''}\u0000${s.coverUrl ?? ''}` : '';
};

/** What the overlays' fields say for the element's Visibility (vspark 0.23,
 *  older hosts ignore it): idle while no song plays, a change on a new song
 *  (the requests: a changed queue). */
const STATES: Record<string, NonNullable<CompositeTypeDef['states']>> = {
  song: {
    idle: (f) => songOf(f)?.isPlaying !== true,
    changed: (now, before) => songKey(now) !== songKey(before),
  },
  requests: {
    changed: (now, before) => JSON.stringify(now[REQ] ?? []) !== JSON.stringify(before[REQ] ?? []),
  },
};

const type = (name: string, settings: CompositeSetting[]): CompositeTypeDef => ({
  type: `${PLUGIN_ID}_${name}`,
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer' },
  settings,
  demo: demoFields,
  states: name === 'requests' ? STATES.requests : STATES.song,
  // The cover, so the user's theme colours can follow it (vspark 0.23).
  ...(name === 'requests' ? {} : { picture: (f: Record<string, unknown>) => songOf(f)?.coverUrl || null }),
});

const BASE_CSS = (root: string, requester = 'block') => `.${root} {
  --sp-font: system-ui, sans-serif; --sp-size: 28px; --sp-color: #ffffff; --sp-accent: #1db954;
  --sp-bg: #000000b3; --sp-radius: 12px; --sp-paused-opacity: 0.4; --sp-cover: 96px;
  --sp-progress-display: block; --sp-requester-display: ${requester}; --sp-artist-display: inline;
  height: 100%; box-sizing: border-box; font-family: var(--sp-font); font-size: var(--sp-size);
  color: var(--sp-color); transition: opacity .4s;
}
.${root}.dim { opacity: var(--sp-paused-opacity); }`;

// `paused` while the song is paused (for animations); `dim` fades the overlay
// itself only on hosts without element Visibility (vspark < 0.23, no `State`):
// newer ones fade the whole element, frame included (`states` below).
const playingClass = (root: string) =>
  `className=\${"${root}" + (${NP}.isPlaying ? "" : " paused" + (typeof State === "function" ? "" : " dim"))}`;

/**
 * The looks of each overlay (the `template` setting; the first is the one
 * placed). Every look declares all `--sp-*` variables (`BASE_CSS`), so the
 * other settings keep working after a switch and keep their values.
 */
const TEMPLATES: Record<string, TemplatePreset[]> = {
  now_playing: [
    {
      id: 'card',
      template: `\${${NP} ? html\`<div ${playingClass('np')}>
  <img className="cover" src=\${${NP}.coverUrl} />
  <div className="text">
    <div className="title">\${${NP}.title}</div>
    <div className="artist">\${${NP}.artist}</div>
    \${${NP}.requestedBy ? html\`<div className="requester">♪ \${${NP}.requestedBy}</div>\` : null}
    <\${Progress} state=\${${NP}} className="progress" />
  </div>
</div>\` : null}`,
      css: `${BASE_CSS('np')}
.np { display: flex; gap: 16px; align-items: center; padding: 12px; background: var(--sp-bg); border-radius: var(--sp-radius); }
.np .cover { width: var(--sp-cover); height: var(--sp-cover); border-radius: calc(var(--sp-radius) * .6); object-fit: cover; }
.np .text { min-width: 0; flex: 1; }
.np .title { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.np .artist { opacity: .8; font-size: .8em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.np .requester { display: var(--sp-requester-display); color: var(--sp-accent); font-size: .65em; }
.np .progress { display: var(--sp-progress-display); margin-top: 8px; height: 6px; border-radius: 3px; background: #ffffff33; }
.np .progress > * { background: var(--sp-accent); border-radius: 3px; }`,
    },
    {
      id: 'bar',
      template: `\${${NP} ? html\`<div ${playingClass('npbar')}>
  <img className="cover" src=\${${NP}.coverUrl} />
  <div className="text"><span className="title">\${${NP}.title}</span><span className="artist"> — \${${NP}.artist}</span></div>
  \${${NP}.requestedBy ? html\`<div className="requester">♪ \${${NP}.requestedBy}</div>\` : null}
  <\${Progress} state=\${${NP}} className="progress" />
</div>\` : null}`,
      css: `${BASE_CSS('npbar')}
.npbar { position: relative; display: flex; align-items: center; gap: 12px; padding: 0 16px 0 0; background: var(--sp-bg); border-radius: var(--sp-radius); overflow: hidden; font-size: calc(var(--sp-size) * .8); }
.npbar .cover { height: 100%; aspect-ratio: 1; object-fit: cover; }
.npbar .text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.npbar .title { font-weight: 700; }
.npbar .artist { opacity: .8; }
.npbar .requester { display: var(--sp-requester-display); flex-shrink: 0; color: var(--sp-accent); font-size: .75em; }
.npbar .progress { display: var(--sp-progress-display); position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: #ffffff22; }
.npbar .progress > * { background: var(--sp-accent); }`,
    },
    {
      id: 'minimal',
      template: `\${${NP} ? html\`<div ${playingClass('nptext')}>
  <div className="title">\${${NP}.title}</div>
  <div className="artist">\${${NP}.artist}</div>
  \${${NP}.requestedBy ? html\`<div className="requester">♪ \${${NP}.requestedBy}</div>\` : null}
  <\${Progress} state=\${${NP}} className="progress" />
</div>\` : null}`,
      css: `${BASE_CSS('nptext')}
.nptext { display: flex; flex-direction: column; justify-content: center; padding-left: 14px; border-left: 4px solid var(--sp-accent); text-shadow: 0 2px 6px #000000aa; }
.nptext .title { font-weight: 800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nptext .artist { font-size: .7em; opacity: .85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nptext .requester { display: var(--sp-requester-display); font-size: .55em; color: var(--sp-accent); }
.nptext .progress { display: var(--sp-progress-display); margin-top: 6px; width: 60%; height: 3px; background: #ffffff33; }
.nptext .progress > * { background: var(--sp-accent); }`,
    },
  ],
  cover: [
    {
      id: 'square',
      template: `\${${NP} ? html\`<img ${playingClass('cover')} src=\${${NP}.coverUrl} />\` : null}`,
      css: `${BASE_CSS('cover')}
.cover { width: 100%; height: 100%; object-fit: cover; border-radius: var(--sp-radius); }`,
    },
    {
      id: 'framed',
      template: `\${${NP} ? html\`<div ${playingClass('frame')}><img src=\${${NP}.coverUrl} /></div>\` : null}`,
      css: `${BASE_CSS('frame')}
.frame { padding: 6%; background: var(--sp-bg); border-radius: var(--sp-radius); box-shadow: 0 8px 24px #00000080; }
.frame img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: calc(var(--sp-radius) * .6); outline: 3px solid var(--sp-accent); }`,
    },
    {
      id: 'record',
      template: `\${${NP} ? html\`<div ${playingClass('disc')}><img src=\${${NP}.coverUrl} /></div>\` : null}`,
      css: `${BASE_CSS('disc')}
.disc { aspect-ratio: 1; max-width: 100%; max-height: 100%; margin: auto; border-radius: 50%; padding: 4%; background: radial-gradient(circle, #222 0 60%, #111 61%); animation: sp-spin 8s linear infinite; }
.disc.paused { animation-play-state: paused; }
.disc img { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: 50%; mask: radial-gradient(circle, transparent 0 7%, #000 7.5%); }
@keyframes sp-spin { to { transform: rotate(360deg); } }`,
    },
  ],
  title: [
    {
      id: 'inline',
      template: `\${${NP} ? html\`<div ${playingClass('songtitle')}>
  <span className="title">\${${NP}.title}</span><span className="artist"> — \${${NP}.artist}</span>
</div>\` : null}`,
      css: `${BASE_CSS('songtitle')}
.songtitle { display: flex; align-items: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.songtitle .title { font-weight: 700; }
.songtitle .artist { display: var(--sp-artist-display); opacity: .8; }`,
    },
    {
      id: 'stacked',
      template: `\${${NP} ? html\`<div ${playingClass('songstack')}>
  <div className="title">\${${NP}.title}</div><div className="artist">\${${NP}.artist}</div>
</div>\` : null}`,
      css: `${BASE_CSS('songstack')}
.songstack { display: flex; flex-direction: column; justify-content: center; }
.songstack > div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.songstack .title { font-weight: 700; }
.songstack .artist { display: var(--sp-artist-display); font-size: .65em; opacity: .8; }`,
    },
    {
      id: 'pill',
      template: `\${${NP} ? html\`<div ${playingClass('songpill')}>
  <span className="note">♪</span><span className="title">\${${NP}.title}</span><span className="artist"> — \${${NP}.artist}</span>
</div>\` : null}`,
      css: `${BASE_CSS('songpill')}
.songpill { display: inline-flex; align-items: center; max-width: 100%; padding: 0 .8em 0 0; background: var(--sp-bg); border-radius: 999px; white-space: nowrap; overflow: hidden; font-size: calc(var(--sp-size) * .75); }
.songpill .note { display: flex; align-items: center; justify-content: center; align-self: stretch; aspect-ratio: 1; margin-right: .5em; background: var(--sp-accent); color: var(--sp-bg); border-radius: 999px; }
.songpill .title { font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.songpill .artist { display: var(--sp-artist-display); white-space: pre; opacity: .8; }`,
    },
  ],
  requests: [
    {
      id: 'list',
      template: `\${${REQ} && ${REQ}.length ? html\`<ol className="requests">
  \${${REQ}.slice(0, 5).map((r) => html\`<li key=\${r.position}>
    <span className="title">\${r.title}</span> — <span className="artist">\${r.artist}</span>
    <span className="requester"> (\${r.requestedBy})</span>
  </li>\`)}
</ol>\` : null}`,
      css: `${BASE_CSS('requests', 'inline')}
.requests { margin: 0; padding: 12px 12px 12px 40px; background: var(--sp-bg); border-radius: var(--sp-radius); font-size: .8em; }
.requests li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.requests .title { font-weight: 700; }
.requests .requester { display: var(--sp-requester-display); color: var(--sp-accent); }`,
    },
    {
      id: 'cards',
      template: `\${${REQ} && ${REQ}.length ? html\`<div className="reqcards">
  \${${REQ}.slice(0, 5).map((r) => html\`<div className="req" key=\${r.position}>
    <span className="pos">\${r.position}</span>
    <div className="text"><div className="title">\${r.title}</div><div className="artist">\${r.artist}<span className="requester"> · \${r.requestedBy}</span></div></div>
  </div>\`)}
</div>\` : null}`,
      css: `${BASE_CSS('reqcards', 'inline')}
.reqcards { display: flex; flex-direction: column; gap: 6px; font-size: .7em; }
.reqcards .req { display: flex; align-items: center; gap: 10px; padding: 6px 10px; background: var(--sp-bg); border-left: 4px solid var(--sp-accent); border-radius: calc(var(--sp-radius) * .5); }
.reqcards .pos { font-weight: 800; color: var(--sp-accent); min-width: 1.2em; text-align: center; }
.reqcards .text { min-width: 0; }
.reqcards .title, .reqcards .artist { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.reqcards .title { font-weight: 700; }
.reqcards .artist { font-size: .8em; opacity: .8; }
.reqcards .requester { display: var(--sp-requester-display); color: var(--sp-accent); }`,
    },
    {
      id: 'upnext',
      template: `\${${REQ} && ${REQ}.length ? html\`<div className="upnext">
  <span className="label">⏭</span>
  <span className="title">\${${REQ}[0].title}</span><span className="artist"> — \${${REQ}[0].artist}</span>
  <span className="requester"> (\${${REQ}[0].requestedBy})</span>
</div>\` : null}`,
      css: `${BASE_CSS('upnext', 'inline')}
.upnext { display: flex; align-items: center; gap: .3em; padding: 0 14px; background: var(--sp-bg); border-radius: var(--sp-radius); white-space: nowrap; overflow: hidden; font-size: .7em; }
.upnext .label { flex-shrink: 0; margin-right: .4em; padding: .1em .5em; background: var(--sp-accent); color: var(--sp-bg); border-radius: 4px; font-size: .9em; }
.upnext .title { font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.upnext .artist { opacity: .8; }
.upnext .requester { display: var(--sp-requester-display); color: var(--sp-accent); }`,
    },
  ],
};

const template = (name: string): CompositeSetting => ({
  key: 'template',
  control: 'template',
  group: 'look',
  links: [
    { part: 'panel', path: 'config.template' },
    { part: 'panel', path: 'config.css' },
  ],
  presets: TEMPLATES[name],
});

export const COMPOSITE_TYPES: CompositeTypeDef[] = [
  type('now_playing', [
    template('now_playing'),
    ...LOOK,
    css('showProgress', '--sp-progress-display', 'select', 'layout', { options: ['block', 'none'] }),
    css('showRequester', '--sp-requester-display', 'select', 'layout', { options: ['block', 'none'] }),
    css('coverSize', '--sp-cover', 'text', 'layout'),
  ]),
  type('cover', [
    template('cover'),
    themed('radius', '--sp-radius', 'text', 'radius'),
    themed('accent', '--sp-accent', 'color', 'accent'),
    themed('background', '--sp-bg', 'color', 'surface'),
    css('pausedOpacity', '--sp-paused-opacity', 'slider', 'behaviour', { min: 0, max: 1, step: 0.05, percent: true }),
  ]),
  type('title', [template('title'), ...LOOK, css('showArtist', '--sp-artist-display', 'select', 'layout', { options: ['inline', 'none'] })]),
  type('requests', [template('requests'), ...LOOK, css('showRequester', '--sp-requester-display', 'select', 'layout', { options: ['inline', 'none'] })]),
];

/** A placeable overlay: its type's first look. */
const preset = (name: string, box: FeedCompositePreset['box']): FeedCompositePreset => ({
  type: `${PLUGIN_ID}_${name}`,
  name: `composite.${name}.name`,
  description: `composite.${name}.description`,
  template: TEMPLATES[name]![0]!.template,
  css: TEMPLATES[name]![0]!.css,
  box,
});

export const COMPOSITE_PRESETS: FeedCompositePreset[] = [
  preset('now_playing', { x: 40, y: 900, width: 640, height: 140 }),
  preset('cover', { x: 40, y: 760, width: 240, height: 240 }),
  preset('title', { x: 40, y: 1000, width: 800, height: 60 }),
  preset('requests', { x: 1400, y: 40, width: 480, height: 260 }),
];
