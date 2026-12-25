import { describe, expect, it } from 'vitest';
import { parseVideoId } from './video-id.js';

describe('parseVideoId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=XwcpiYqmEWc', 'XwcpiYqmEWc'],
    ['https://youtube.com/watch?v=XwcpiYqmEWc&t=42s&list=PL123', 'XwcpiYqmEWc'],
    ['https://youtu.be/XwcpiYqmEWc?si=abc', 'XwcpiYqmEWc'],
    ['https://www.youtube.com/shorts/XwcpiYqmEWc', 'XwcpiYqmEWc'],
    ['https://music.youtube.com/watch?v=XwcpiYqmEWc', 'XwcpiYqmEWc'],
    ['  https://m.youtube.com/watch?v=XwcpiYqmEWc  ', 'XwcpiYqmEWc'],
  ])('%s', (url, id) => {
    expect(parseVideoId(url)).toEqual({ ok: true, videoId: id });
  });

  it.each(['not a url', 'https://vimeo.com/123', 'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/'])(
    'rejects %s',
    (url) => {
      expect(parseVideoId(url).ok).toBe(false);
    },
  );
});
