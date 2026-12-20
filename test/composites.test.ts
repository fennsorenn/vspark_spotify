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
