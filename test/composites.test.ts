import { describe, expect, it } from 'vitest';
import { COMPOSITE_PRESETS, COMPOSITE_TYPES } from '../src/shared/composites.js';
import { FIELD } from '../src/shared/ids.js';

describe('overlay looks (template setting)', () => {
  for (const def of COMPOSITE_TYPES) {
    const tpl = def.settings.find((s) => s.control === 'template');
    describe(def.type, () => {
      it('offers several looks and places the first', () => {
        expect(tpl?.presets?.length).toBeGreaterThanOrEqual(2);
        const placed = COMPOSITE_PRESETS.find((p) => p.type === def.type)!;
        expect(placed.template).toBe(tpl!.presets![0]!.template);
        expect(placed.css).toBe(tpl!.presets![0]!.css);
      });

      it('every look declares each CSS variable the settings link', () => {
        const vars = def.settings.flatMap((s) => (s.links ?? []).map((l) => l.cssVar).filter((v): v is string => !!v));
        for (const p of tpl!.presets!)
          for (const v of vars) expect(p.css, `${p.id} declares ${v}`).toMatch(new RegExp(`${v}\\s*:`));
      });

    });
  }

  it('look ids are unique across overlays (they share option labels)', () => {
    const ids = COMPOSITE_TYPES.flatMap((d) => d.settings.find((s) => s.control === 'template')!.presets!.map((p) => p.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('demo data', () => {
  it('every overlay fills the now-playing and request fields', () => {
    for (const def of COMPOSITE_TYPES) {
      const d = def.demo?.({}) ?? {};
      expect(d[FIELD.nowPlaying], def.type).toMatchObject({ title: expect.any(String), isPlaying: true });
      expect(Array.isArray(d[FIELD.requests]), def.type).toBe(true);
    }
  });
});

describe('theme values', () => {
  it('font, colours, background and corners follow the theme', () => {
    const themed: Record<string, string> = {};
    for (const def of COMPOSITE_TYPES)
      for (const s of def.settings)
        for (const l of s.links ?? []) if (l.cssVar && l.themeVar) themed[l.cssVar] = l.themeVar;
    expect(themed).toEqual({
      '--sp-font': 'font',
      '--sp-color': 'text',
      '--sp-accent': 'accent',
      '--sp-bg': 'surface',
      '--sp-radius': 'radius',
    });
  });
});

describe('element Visibility states (vspark 0.23)', () => {
  const def = (n: string) =>
    COMPOSITE_TYPES.find((d) => d.type.endsWith(`_${n}`))! as (typeof COMPOSITE_TYPES)[number] & {
      states?: {
        idle?: (f: Record<string, unknown>) => boolean;
        changed?: (a: Record<string, unknown>, b: Record<string, unknown>) => boolean;
      };
    };
  const np = (title: string, isPlaying = true) => ({ [FIELD.nowPlaying]: { title, artist: 'A', isPlaying } });

  it('song overlays: idle while nothing plays, a change on a new song', () => {
    for (const n of ['now_playing', 'cover', 'title']) {
      const s = def(n).states!;
      expect(s.idle!(np('x'))).toBe(false);
      expect(s.idle!(np('x', false))).toBe(true);
      expect(s.idle!({})).toBe(true);
      expect(s.changed!(np('x', false), np('x'))).toBe(false);
      expect(s.changed!(np('y'), np('x'))).toBe(true);
    }
  });

  it('requests: a change when the queue changes, never idle', () => {
    const s = def('requests').states!;
    const q = (...t: string[]) => ({ [FIELD.requests]: t.map((title, i) => ({ position: i + 1, title })) });
    expect(s.idle).toBeUndefined();
    expect(s.changed!(q('a'), q('a'))).toBe(false);
    expect(s.changed!(q('a', 'b'), q('a'))).toBe(true);
  });

  it('the overlay fades itself only on hosts without State', () => {
    const tpl = def('now_playing').settings.find((s) => s.control === 'template')!.presets![0]!;
    expect(tpl.template).toContain('typeof State === "function" ? "" : " dim"');
    expect(tpl.css).toMatch(/\.dim \{ opacity: var\(--sp-paused-opacity\); \}/);
    expect(tpl.css).not.toMatch(/\.paused \{ opacity/);
  });
});

describe('the cover as the picture (vspark 0.23)', () => {
  const def = (n: string) =>
    COMPOSITE_TYPES.find((d) => d.type.endsWith(`_${n}`))! as (typeof COMPOSITE_TYPES)[number] & {
      picture?: (f: Record<string, unknown>) => string | null | undefined;
    };

  it('song overlays show the cover; nothing without a song', () => {
    for (const n of ['now_playing', 'cover', 'title']) {
      const p = def(n).picture!;
      expect(p({ [FIELD.nowPlaying]: { title: 'x', coverUrl: 'https://i.scdn.co/image/a' } })).toBe(
        'https://i.scdn.co/image/a'
      );
      expect(p({})).toBeNull();
    }
    expect(def('requests').picture).toBeUndefined();
  });
});

describe('picture source (colour sets)', () => {
  it('offers the playing song’s cover project-wide', async () => {
    const { fakeActions } = await import('./fakeSdk.js');
    const factory = (await import('../src/shared/index.js')).default;
    const out = factory({ actions: fakeActions(), composites: {} } as never) as {
      pictureSources?: { id: string; name: string; picture: (f: Record<string, unknown>) => unknown }[];
    };
    const src = out.pictureSources?.find((s) => s.id === 'spotify_song');
    expect(src?.name).toBe('pictureSource.song');
    expect(src!.picture({ [FIELD.nowPlaying]: { coverUrl: 'https://i.scdn.co/x' } })).toBe('https://i.scdn.co/x');
    expect(src!.picture({})).toBeNull();
  });
});
