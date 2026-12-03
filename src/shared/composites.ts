import type { CompositeSetting, CompositeTypeDef, FeedCompositePreset } from '@vspark/plugin-sdk';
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

const css = (key: string, cssVar: string, control: CompositeSetting['control'], group = 'look', extra: Partial<CompositeSetting> = {}): CompositeSetting => ({
  key,
  control,
  group,
  links: [{ part: 'panel', path: 'config.css', cssVar }],
  ...extra,
});

const LOOK: CompositeSetting[] = [
  css('font', '--sp-font', 'text'),
  css('size', '--sp-size', 'text'),
  css('color', '--sp-color', 'color'),
  css('accent', '--sp-accent', 'color'),
  css('background', '--sp-bg', 'color'),
  css('radius', '--sp-radius', 'text'),
  css('pausedOpacity', '--sp-paused-opacity', 'slider', 'behaviour', { min: 0, max: 1, step: 0.05, percent: true }),
];

const type = (name: string, settings: CompositeSetting[]): CompositeTypeDef => ({
  type: `${PLUGIN_ID}_${name}`,
  rootRtype: 'compose_layer',
  parts: { panel: 'compose_layer' },
  settings,
});

export const COMPOSITE_TYPES: CompositeTypeDef[] = [
  type('now_playing', [
    ...LOOK,
    css('showProgress', '--sp-progress-display', 'select', 'layout', { options: ['block', 'none'] }),
    css('showRequester', '--sp-requester-display', 'select', 'layout', { options: ['block', 'none'] }),
    css('coverSize', '--sp-cover', 'text', 'layout'),
  ]),
  type('cover', [css('radius', '--sp-radius', 'text'), css('pausedOpacity', '--sp-paused-opacity', 'slider', 'behaviour', { min: 0, max: 1, step: 0.05, percent: true })]),
  type('title', [...LOOK, css('showArtist', '--sp-artist-display', 'select', 'layout', { options: ['inline', 'none'] })]),
  type('requests', [...LOOK, css('showRequester', '--sp-requester-display', 'select', 'layout', { options: ['inline', 'none'] })]),
];

const BASE_CSS = (root: string) => `.${root} {
  --sp-font: system-ui, sans-serif; --sp-size: 28px; --sp-color: #ffffff; --sp-accent: #1db954;
  --sp-bg: #000000b3; --sp-radius: 12px; --sp-paused-opacity: 0.4; --sp-cover: 96px;
  --sp-progress-display: block; --sp-requester-display: block; --sp-artist-display: inline;
  height: 100%; box-sizing: border-box; font-family: var(--sp-font); font-size: var(--sp-size);
  color: var(--sp-color); transition: opacity .4s;
}
.${root}.paused { opacity: var(--sp-paused-opacity); }`;

const playingClass = (root: string) => `className=\${"${root}" + (${NP}.isPlaying ? "" : " paused")}`;

export const COMPOSITE_PRESETS: FeedCompositePreset[] = [
  {
    type: `${PLUGIN_ID}_now_playing`,
    name: 'composite.now_playing.name',
    description: 'composite.now_playing.description',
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
    box: { x: 40, y: 900, width: 640, height: 140 },
  },
  {
    type: `${PLUGIN_ID}_cover`,
    name: 'composite.cover.name',
    description: 'composite.cover.description',
    template: `\${${NP} ? html\`<img ${playingClass('cover')} src=\${${NP}.coverUrl} />\` : null}`,
    css: `${BASE_CSS('cover')}
.cover { width: 100%; height: 100%; object-fit: cover; border-radius: var(--sp-radius); }`,
    box: { x: 40, y: 760, width: 240, height: 240 },
  },
  {
    type: `${PLUGIN_ID}_title`,
    name: 'composite.title.name',
    description: 'composite.title.description',
    template: `\${${NP} ? html\`<div ${playingClass('songtitle')}>
  <span className="title">\${${NP}.title}</span><span className="artist"> — \${${NP}.artist}</span>
</div>\` : null}`,
    css: `${BASE_CSS('songtitle')}
.songtitle { display: flex; align-items: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.songtitle .title { font-weight: 700; }
.songtitle .artist { display: var(--sp-artist-display); opacity: .8; }`,
    box: { x: 40, y: 1000, width: 800, height: 60 },
  },
  {
    type: `${PLUGIN_ID}_requests`,
    name: 'composite.requests.name',
    description: 'composite.requests.description',
    template: `\${${REQ} && ${REQ}.length ? html\`<ol className="requests">
  \${${REQ}.slice(0, 5).map((r) => html\`<li key=\${r.position}>
    <span className="title">\${r.title}</span> — <span className="artist">\${r.artist}</span>
    <span className="requester"> (\${r.requestedBy})</span>
  </li>\`)}
</ol>\` : null}`,
    css: `${BASE_CSS('requests')}
.requests { margin: 0; padding: 12px 12px 12px 40px; background: var(--sp-bg); border-radius: var(--sp-radius); font-size: .8em; }
.requests li { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.requests .title { font-weight: 700; }
.requests .requester { display: var(--sp-requester-display); color: var(--sp-accent); }`,
    box: { x: 1400, y: 40, width: 480, height: 260 },
  },
];
