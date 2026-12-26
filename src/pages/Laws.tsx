import { PageHeader, Spinner } from '../components/ui';
import { usePublicContent } from '../lib/usePublicContent';

export default function Laws() {
  const { content, error } = usePublicContent();

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="Laws and gazette"
        title="Laws of the Kingdom of Eelam"
        description="Published Acts of the Kingdom, listed by chapter. The Government publishes the laws that set up public services and protect the rights of citizens and residents."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
          The list of laws could not be loaded. Please refresh the page.
        </div>
      )}
      {!content && !error && <Spinner label="Loading laws…" />}

      {content && (
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h2 className="card-title">Acts in force</h2>
              <p className="text-xs text-muted">Summary of each Act. Ask the responsible department for the full text and guidance.</p>
            </div>
          </div>
          <ul className="divide-y divide-line">
            {content.laws.map((law) => (
              <li key={`${law.chapter}-${law.title}`} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:gap-6">
                <div className="w-28 shrink-0">
                  <p className="font-mono text-xs font-bold text-royal-burgundy">Chapter {law.chapter}</p>
                  <p className="text-xs text-muted">{law.year}</p>
                </div>
                <div>
                  <h3 className="font-display text-lg leading-tight font-bold text-royal-green">{law.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/75">{law.summary}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
