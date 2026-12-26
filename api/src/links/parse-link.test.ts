import { expect, it } from 'vitest';
import { parseLink } from './parse-link.js';

it('YouTube: the video is known at once', () => {
  expect(parseLink('https://youtu.be/XwcpiYqmEWc?si=abc')).toEqual({
    ok: true,
    link: { sourceUrl: 'https://www.youtube.com/watch?v=XwcpiYqmEWc', videoId: 'XwcpiYqmEWc' },
  });
});

it('Spotify: the video is not known yet', () => {
  expect(parseLink('https://open.spotify.com/intl-de/track/6K4t31amVTZDgR3sKmwUJJ?si=abc')).toEqual({
    ok: true,
    link: { sourceUrl: 'https://open.spotify.com/track/6K4t31amVTZDgR3sKmwUJJ', videoId: null },
  });
});

it('anything else is refused', () => {
  expect(parseLink('https://vimeo.com/123')).toEqual({ ok: false, error: 'not a YouTube video or Spotify track link' });
});
