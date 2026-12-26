import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { DemoSongs } from './DemoSongs';
import { Metronome } from './Metronome';
import { parseTab } from './parse-tab';
import { Player, type YouTubePlayer } from './Player';
import { TabLine, TabView } from './TabView';

type Status = 'downloading' | 'separating' | 'transcribing' | 'done' | 'failed';
type Job = {
  id: string;
  status: Status;
  title: string | null;
  videoId: string | null;
  bpm: number | null;
  tab: string | null;
  beats: number[] | null;
  error: string | null;
  failedStage: string | null;
};

const STEPS: { status: Status; label: string }[] = [
  { status: 'downloading', label: 'Getting the audio' },
  { status: 'separating', label: 'Pulling out the drums' },
  { status: 'transcribing', label: 'Writing down the hits' },
  { status: 'done', label: 'Play' },
];
const STAGE_TO_STATUS: Record<string, Status> = { download: 'downloading', separate: 'separating', transcribe: 'transcribing' };

/** The GitHub Pages build has no api behind it: it shows songs transcribed ahead, see web/demo. */
const IS_DEMO_SITE = import.meta.env.MODE === 'demo';

const jobIdFromUrl = () => new URLSearchParams(location.search).get('job');

const [DEMO] = parseTab(`Bar 1
CY|x---------------|----------------|
HH|--x-x-x-x-x-x-o-|x-x-x-x-x-x-x---|
TT|----------------|-------------oo-|
SD|----o-------o---|----o-------o--o|
BD|o-----o-o-------|o-----o-o-------|`);

/** The start page shows the product itself: two bars of tab with the playhead running. */
function Demo() {
  return (
    <div className="sheet demo" aria-hidden>
      <div className="tab">
        <div className="demo-bars">
          <TabLine bars={DEMO.bars} firstNumber={1} />
          <div className="demo-track">
            <div className="playhead" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Four steps, so progress is a drummer's count-in. */
function CountIn({ job }: { job: Job }) {
  const current = job.status === 'failed' ? STAGE_TO_STATUS[job.failedStage ?? ''] : job.status;
  const currentIndex = STEPS.findIndex((s) => s.status === current);
  return (
    <div className="count-in">
      <ol>
        {STEPS.map((s, i) => {
          const state = i < currentIndex ? 'past' : i > currentIndex ? 'todo' : job.status === 'failed' ? 'failed' : 'active';
          return (
            <li key={s.status} className={state} aria-current={state === 'active' ? 'step' : undefined}>
              {s.label}
            </li>
          );
        })}
      </ol>
      {job.status === 'failed' ? (
        <p className="error" role="alert">
          Stopped here: {job.error}. Try the link again, or use a different one.
        </p>
      ) : (
        <p>Usually a minute or two.{job.videoId && ' You can play the video while you wait.'}</p>
      )}
    </div>
  );
}

const onHashChange = (notify: () => void) => {
  addEventListener('hashchange', notify);
  return () => removeEventListener('hashchange', notify);
};

function Pages({ metronome }: { metronome: boolean }) {
  return (
    <nav className="pages" aria-label="Pages">
      <a href="#tab" aria-current={metronome ? undefined : 'page'}>
        Drum tab
      </a>
      <a href="#metronome" aria-current={metronome ? 'page' : undefined}>
        Metronome
      </a>
    </nav>
  );
}

function Key() {
  return (
    <dl className="key">
      <dt>CY</dt>
      <dd>Cymbals</dd>
      <dt>HH</dt>
      <dd>
        Hi-hat, <b>x</b> closed, <b>o</b> open
      </dd>
      <dt>TT</dt>
      <dd>
        Toms, <b>f</b> flam
      </dd>
      <dt>SD</dt>
      <dd>
        Snare, <b>f</b> flam
      </dd>
      <dt>FT</dt>
      <dd>Floor tom</dd>
      <dt>BD</dt>
      <dd>Kick</dd>
      <dt>1e&amp;a</dt>
      <dd>Sixteenths</dd>
      <dt>1tl</dt>
      <dd>Triplets</dd>
    </dl>
  );
}

export function App() {
  const [url, setUrl] = useState('');
  const [jobId, setJobId] = useState(jobIdFromUrl);
  const [job, setJob] = useState<Job | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const player = useRef<YouTubePlayer>(null);
  const metronome = useSyncExternalStore(onHashChange, () => location.hash === '#metronome');

  // one SSE stream per job: current state first, then live updates until done/failed
  useEffect(() => {
    if (!jobId) return;
    if (IS_DEMO_SITE) {
      fetch(`songs/${jobId}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then(setJob);
      return;
    }
    let es: EventSource;
    let retry: number | undefined;
    let stopped = false;
    const connect = () => {
      es = new EventSource(`/api/jobs/${jobId}/events`);
      es.onmessage = (e) => {
        const next: Job = JSON.parse(e.data);
        setJob(next);
        if (next.status === 'done' || next.status === 'failed') es.close();
      };
      // EventSource gives up for good on a 502, which is what nginx answers while the api restarts, so reconnect by hand
      es.onerror = async () => {
        es.close();
        const res = await fetch(`/api/jobs/${jobId}`).catch(() => null);
        if (!stopped && res?.status !== 404) retry = window.setTimeout(connect, 2000);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      es.close();
    };
  }, [jobId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    }).catch(() => null);
    if (!res || res.status >= 500) return setFormError('The server is not responding. Try again in a minute.');
    const body = await res.json();
    if (!res.ok) return setFormError(`Can’t use that link: ${body.message}`);
    setJob(body);
    setJobId(body.id);
    history.replaceState(null, '', `?job=${body.id}`);
  }

  async function copy() {
    if (!job?.tab) return;
    await navigator.clipboard.writeText(job.tab);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const busy = !!job && job.status !== 'done' && job.status !== 'failed';

  if (metronome) {
    return (
      <>
        <header className="top">
          <a className="brand" href="./">
            Drum Tabs
          </a>
          <Pages metronome />
        </header>
        <Metronome key={job?.bpm} songBpm={job?.bpm ?? null} />
      </>
    );
  }

  return (
    <>
      <header className={jobId ? 'top' : 'top start'}>
        <Pages metronome={false} />
        {jobId ? (
          <a className="brand" href="./">
            Drum Tabs
          </a>
        ) : (
          <div>
            <h1>Drum Tabs</h1>
            <p>
              {IS_DEMO_SITE
                ? 'Turns a YouTube link into the drum part, written out and in time with the video.'
                : 'Paste a YouTube or Spotify link and get the drum part, written out and in time with the video.'}
            </p>
          </div>
        )}
        {IS_DEMO_SITE ? (
          <DemoSongs current={jobId} />
        ) : (
          <form onSubmit={submit}>
            <label htmlFor="url">YouTube or Spotify link</label>
            <div className="field">
              <input
                id="url"
                type="url"
                required
                placeholder="https://www.youtube.com/watch?v=…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-describedby={formError ? 'url-error' : undefined}
              />
              <button disabled={busy}>{busy ? 'Working…' : 'Get tab'}</button>
            </div>
            {formError && (
              <p className="error" id="url-error" role="alert">
                {formError}
              </p>
            )}
          </form>
        )}
      </header>

      {!jobId && <Demo />}

      {job && (
        <main className="job">
          <h1>{job.title ?? 'Finding the song…'}</h1>
          <aside>
            {job.videoId && <Player key={job.videoId} videoId={job.videoId} title={job.title ?? 'YouTube video'} playerRef={player} />}
            {job.tab && (
              <>
                {!!job.bpm && (
                  <p className="bpm">
                    <b>{job.bpm}</b> BPM
                  </p>
                )}
                <div className="actions">
                  <button onClick={copy}>{copied ? 'Copied' : 'Copy tab'}</button>
                  <a href={IS_DEMO_SITE ? `data:text/plain;charset=utf-8,${encodeURIComponent(job.tab)}` : `/api/jobs/${job.id}/tab.txt`} download={`${job.videoId}.txt`}>Download .txt</a>
                </div>
                <Key />
              </>
            )}
          </aside>
          {job.tab ? (
            <div className="sheet">
              <TabView text={job.tab} beats={job.beats ?? []} playerRef={player} />
            </div>
          ) : (
            <CountIn job={job} />
          )}
        </main>
      )}
    </>
  );
}
