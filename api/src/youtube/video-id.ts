export type VideoIdResult = { ok: true; videoId: string } | { ok: false; error: string };

const ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com']);

export function parseVideoId(input: string): VideoIdResult {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: 'not a URL' };
  }
  const id =
    url.hostname === 'youtu.be'
      ? url.pathname.slice(1)
      : HOSTS.has(url.hostname)
        ? url.pathname.startsWith('/shorts/')
          ? url.pathname.split('/')[2]
          : url.searchParams.get('v')
        : null;
  return id && ID.test(id) ? { ok: true, videoId: id } : { ok: false, error: 'not a YouTube video link' };
}
