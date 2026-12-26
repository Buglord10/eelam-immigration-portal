import { Link } from 'react-router-dom';
import { PageHeader, Spinner } from '../components/ui';
import { formatDate } from '../lib/format';
import { usePublicContent } from '../lib/usePublicContent';

export default function News() {
  const { content, error } = usePublicContent();

  return (
    <div className="container-page py-10">
      <PageHeader
        kicker="News"
        title="News and announcements"
        description="Official notices from the Government of the Kingdom of Eelam and its ministries and departments."
      />

      {error && (
        <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
          The news list could not be loaded. Please refresh the page.
        </div>
      )}
      {!content && !error && <Spinner label="Loading news…" />}

      {content && (
        <div className="grid gap-5 lg:grid-cols-2">
          {content.news.map((item) => (
            <article key={item.slug} className="card flex h-full flex-col p-6">
              <p className="text-xs text-muted">
                {formatDate(item.date)} · {item.department}
              </p>
              <h2 className="mt-1 font-display text-xl leading-tight font-bold text-royal-burgundy">{item.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-ink/75">{item.summary}</p>
              <Link to={`/news/${item.slug}`} className="btn-outline btn-sm mt-4 self-start">
                Read the announcement
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
