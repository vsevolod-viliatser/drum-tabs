import { useEffect, useState, type FormEvent } from 'react';
import { TabView } from './TabView';

type Status = 'downloading' | 'separating' | 'transcribing' | 'done' | 'failed';
type Job = {
  id: string;
  status: Status;
  title: string | null;
  videoId: string;
  bpm: number | null;
  tab: string | null;
  error: string | null;
  failedStage: string | null;
};

const STEPS: { status: Status; label: string }[] = [
  { status: 'downloading', label: 'Downloading audio' },
  { status: 'separating', label: 'Separating drums' },
  { status: 'transcribing', label: 'Transcribing hits' },
  { status: 'done', label: 'Tab ready' },
];
const STAGE_TO_STATUS: Record<string, Status> = { download: 'downloading', separate: 'separating', transcribe: 'transcribing' };

const jobIdFromUrl = () => new URLSearchParams(location.search).get('job');

export function App() {
  const [url, setUrl] = useState('');
  const [jobId, setJobId] = useState(jobIdFromUrl);
  const [job, setJob] = useState<Job | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // one SSE stream per job: current state first, then live updates until done/failed
  useEffect(() => {
    if (!jobId) return;
    const es = new EventSource(`/api/jobs/${jobId}/events`);
    es.onmessage = (e) => {
      const next: Job = JSON.parse(e.data);
      setJob(next);
      if (next.status === 'done' || next.status === 'failed') es.close();
    };
    es.onerror = () => {
      // stream ended or api restarted: fall back to one plain read
      es.close();
      fetch(`/api/jobs/${jobId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => j && setJob(j));
    };
    return () => es.close();
  }, [jobId]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const body = await res.json();
    if (!res.ok) return setFormError(body.message ?? 'Something went wrong');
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

  const current = job?.status === 'failed' ? STAGE_TO_STATUS[job.failedStage ?? ''] : job?.status;
  const currentIndex = STEPS.findIndex((s) => s.status === current);
  const busy = !!job && job.status !== 'done' && job.status !== 'failed';

  return (
    <main>
      <h1>Drum Tabs</h1>
      <p className="lead">Paste a YouTube link, get the drum part as a tab.</p>

      <form onSubmit={submit}>
        <input
          type="url"
          required
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button disabled={busy}>{busy ? 'Working…' : 'Get tab'}</button>
      </form>
      {formError && <p className="error">{formError}</p>}

      {job && (
        <section>
          {job.title && <h2>{job.title}</h2>}
          <ol className="steps">
            {STEPS.map((s, i) => {
              const state =
                job.status === 'failed' && i === currentIndex
                  ? 'failed'
                  : i < currentIndex || job.status === 'done'
                    ? 'done'
                    : i === currentIndex
                      ? 'active'
                      : 'todo';
              return (
                <li key={s.status} className={state}>
                  {s.label}
                </li>
              );
            })}
          </ol>

          {job.status === 'failed' && <p className="error">Failed: {job.error}</p>}

          <div className="player-and-tab">
            <iframe
              key={job.videoId} // a new src on the same iframe would add a browser-history entry
              className="player"
              src={`https://www.youtube-nocookie.com/embed/${job.videoId}`}
              title={job.title ?? 'YouTube video'}
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
            />
            {job.tab && (
              <div className="tab-column">
                <div className="actions">
                  {!!job.bpm && <span className="bpm">~{job.bpm} BPM</span>}
                  <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
                  <a href={`/api/jobs/${job.id}/tab.txt`}>Download .txt</a>
                </div>
                <TabView text={job.tab} />
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
