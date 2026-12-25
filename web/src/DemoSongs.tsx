const SONGS = [
  { slug: 'tame-impala', title: 'Tame Impala, The Less I Know The Better' },
  { slug: 'nirvana', title: 'Nirvana, In Bloom' },
  { slug: 'system-of-a-down', title: 'System of a Down, Toxicity' },
];

/** Takes the place of the link form on the demo site. */
export function DemoSongs({ current }: { current: string | null }) {
  return (
    <nav className="demo-songs" aria-label="Songs">
      <ul>
        {SONGS.map(({ slug, title }) => (
          <li key={slug}>
            <a href={`?job=${slug}`} aria-current={slug === current ? 'page' : undefined}>
              {title}
            </a>
          </li>
        ))}
      </ul>
      <p>
        These three were transcribed ahead. To do your own song,{' '}
        <a href="https://github.com/vsevolod-viliatser/drum-tabs#run-it">run it on your computer</a>.
      </p>
    </nav>
  );
}
