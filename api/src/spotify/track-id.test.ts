import { describe, expect, it } from 'vitest';
import { parseTrackId } from './track-id.js';

const ID = '6K4t31amVTZDgR3sKmwUJJ';

describe('parseTrackId', () => {
  it.each([
    `https://open.spotify.com/track/${ID}`,
    `https://open.spotify.com/track/${ID}?si=abc123`,
    `https://open.spotify.com/intl-de/track/${ID}`,
    `  https://open.spotify.com/track/${ID}  `,
  ])('%s', (url) => {
    expect(parseTrackId(url)).toEqual({ ok: true, trackId: ID });
  });

  it.each([
    'not a url',
    `https://open.spotify.com/album/${ID}`,
    `https://open.spotify.com/playlist/${ID}`,
    'https://open.spotify.com/track/short',
    `https://open.spotify.com.evil.com/track/${ID}`,
  ])('rejects %s', (url) => {
    expect(parseTrackId(url).ok).toBe(false);
  });
});
