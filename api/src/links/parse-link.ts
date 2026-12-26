import { parseTrackId } from '../spotify/track-id.js';
import { parseVideoId } from '../youtube/video-id.js';

/** sourceUrl is normalized (no playlists, timestamps or share ids): the same song pasted twice must give the same string. */
export type SongLink = { sourceUrl: string; videoId: string | null };
export type LinkResult = { ok: true; link: SongLink } | { ok: false; error: string };

export function parseLink(input: string): LinkResult {
  const video = parseVideoId(input);
  if (video.ok) return { ok: true, link: { sourceUrl: `https://www.youtube.com/watch?v=${video.videoId}`, videoId: video.videoId } };

  const track = parseTrackId(input);
  if (track.ok) return { ok: true, link: { sourceUrl: `https://open.spotify.com/track/${track.trackId}`, videoId: null } };
  return { ok: false, error: 'not a YouTube video or Spotify track link' };
}
