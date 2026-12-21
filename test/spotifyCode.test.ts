import { describe, expect, it, vi } from 'vitest';
import { parseCodeSvg, SpotifyCodes } from '../src/core/spotifyCode.js';

const HEIGHTS = [11, 39, 18, 18, 46, 53, 18, 32, 18, 46, 18, 60, 18, 39, 32, 60, 32, 32, 25, 18, 32, 60, 11];
const svg = (hs: number[]) =>
  `<svg><rect x="0" y="0" width="400" height="100" fill="#000000"/>` +
  hs.map((h, i) => `<rect x="${100 + i * 12.42}" y="${50 - h / 2}" width="6.71" height="${h.toFixed(2)}" rx="3.36" ry="3.36" fill="#ffffff"/>`).join('') +
  `</svg>`;

describe('Spotify Code bars', () => {
  it('reads the 23 bar heights as levels 0–7', () => {
    expect(parseCodeSvg(svg(HEIGHTS))).toEqual([0, 4, 1, 1, 5, 6, 1, 3, 1, 5, 1, 7, 1, 4, 3, 7, 3, 3, 2, 1, 3, 7, 0]);
  });

  it('is no code when the SVG is not one', () => {
    expect(parseCodeSvg(svg(HEIGHTS.slice(1)))).toBeNull();
    expect(parseCodeSvg('<html>nope</html>')).toBeNull();
  });

  it('fetches each track once; a failure is no code', async () => {
    const fetch = vi.fn(async (url: string) =>
      url.endsWith(':bad') ? new Response('', { status: 404 }) : new Response(svg(HEIGHTS))
    ) as unknown as typeof globalThis.fetch;
    const codes = new SpotifyCodes(fetch);
    expect(codes.get('spotify:track:abc')).toBeUndefined();
    const [a, b] = await Promise.all([codes.load('spotify:track:abc'), codes.load('spotify:track:abc')]);
    expect(a).toHaveLength(23);
    expect(b).toBe(a);
    expect(codes.get('spotify:track:abc')).toBe(a);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://scannables.scdn.co/uri/plain/svg/000000/white/640/spotify:track:abc');
    expect(await codes.load('spotify:episode:x')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
