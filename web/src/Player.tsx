import { useEffect, useRef, type RefObject } from 'react';

/** The part of the YouTube IFrame API we use: https://developers.google.com/youtube/iframe_api_reference */
export type YouTubePlayer = { getCurrentTime(): number };
type YouTubeApi = { Player: new (el: HTMLIFrameElement, opts: { events: { onReady(e: { target: YouTubePlayer }): void } }) => unknown };
declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YouTubeApi> | undefined;
const loadApi = () =>
  (api ??= new Promise((resolve) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.append(script);
  }));

/** Plain iframe first, API attached on top: if the script is blocked, the video still plays, just without the playhead. */
export function Player({ videoId, title, playerRef }: { videoId: string; title: string; playerRef: RefObject<YouTubePlayer | null> }) {
  const iframe = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadApi().then((yt) => {
      if (cancelled) return;
      new yt.Player(iframe.current!, {
        events: {
          onReady: (e) => {
            if (!cancelled) playerRef.current = e.target;
          },
        },
      });
    });
    return () => {
      cancelled = true;
      playerRef.current = null;
    };
  }, [playerRef]);

  return (
    <iframe
      ref={iframe}
      className="player"
      src={`https://www.youtube-nocookie.com/embed/${videoId}?enablejsapi=1&origin=${encodeURIComponent(location.origin)}`}
      title={title}
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
