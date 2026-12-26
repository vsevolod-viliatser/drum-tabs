export type TrackIdResult = { ok: true; trackId: string } | { ok: false; error: string };

const TRACK_PATH = /^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})$/;

export function parseTrackId(input: string): TrackIdResult {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: 'not a URL' };
  }
  const id = url.hostname === 'open.spotify.com' ? TRACK_PATH.exec(url.pathname)?.[1] : null;
  return id ? { ok: true, trackId: id } : { ok: false, error: 'not a Spotify track link' };
}
