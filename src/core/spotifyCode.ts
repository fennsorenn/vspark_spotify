/**
 * A track's Spotify Code — the scannable row of 23 bars — as bar heights, so a
 * look can draw it (e.g. as a progress bar). Read from the SVG that Spotify's
 * own code generator serves; that address is not a documented API and may
 * change, so a failure only means "no code" (the field stays without one).
 */

const BASE = 'https://scannables.scdn.co/uri/plain/svg/000000/white/640/';
/** Bars of a code; the 1st, middle and last are fixed reference bars. */
export const CODE_BARS = 23;

/** The bar heights (0–7) of a code SVG, or null when it isn't one. */
export function parseCodeSvg(svg: string): number[] | null {
  const heights = [...svg.matchAll(/<rect\b[^>]*\bheight="([\d.]+)"/g)].map((m) => Number(m[1]));
  const bars = heights.slice(1); // the first rect is the background
  if (bars.length !== CODE_BARS) return null;
  const levels = bars.map((h) => Math.round((h - 11) / 7));
  return levels.every((l) => l >= 0 && l <= 7) ? levels : null;
}

/** Codes by track URI, fetched once each (the last 50 kept). */
export class SpotifyCodes {
  private readonly known = new Map<string, number[] | null>();
  private readonly loading = new Map<string, Promise<number[] | null>>();

  constructor(private readonly fetchImpl: typeof fetch) {}

  /** The code if already known: an array, null (none), or undefined (not yet). */
  get(uri: string): number[] | null | undefined {
    return this.known.get(uri);
  }

  load(uri: string): Promise<number[] | null> {
    if (this.known.has(uri)) return Promise.resolve(this.known.get(uri)!);
    const busy = this.loading.get(uri);
    if (busy) return busy;
    const p = (async () => {
      try {
        if (!/^spotify:track:[A-Za-z0-9]+$/.test(uri)) return null;
        const res = await this.fetchImpl(BASE + uri);
        return res.ok ? parseCodeSvg(await res.text()) : null;
      } catch {
        return null;
      }
    })().then((code) => {
      this.loading.delete(uri);
      this.known.set(uri, code);
      if (this.known.size > 50) this.known.delete(this.known.keys().next().value!);
      return code;
    });
    this.loading.set(uri, p);
    return p;
  }
}
