import { Link, useParams } from 'react-router-dom';
import { Spinner } from '../components/ui';
import { formatDate } from '../lib/format';
import { usePublicContent } from '../lib/usePublicContent';

export default function NewsArticle() {
  const { slug } = useParams();
  const { content, error } = usePublicContent();
  const item = content?.news.find((n) => n.slug === slug);

  return (
    <div className="container-page py-10">
      <div className="mx-auto max-w-3xl">
        <Link to="/news" className="btn-ghost btn-sm mb-4 -ml-2">
          ← All news
        </Link>

        {error && (
          <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">
            The announcement could not be loaded. Please refresh the page.
          </div>
        )}
        {!content && !error && <Spinner label="Loading announcement…" />}

        {content && !item && (
          <div className="card p-8 text-center">
            <p className="font-display text-2xl font-bold text-royal-burgundy">Announcement not found</p>
            <p className="mt-2 text-sm text-muted">The announcement may have been removed or the address may be wrong.</p>
            <Link to="/news" className="btn-primary mt-5">
              Back to news
            </Link>
          </div>
        )}

        {item && (
          <article className="card overflow-hidden">
            <div className="hero-pattern px-6 py-8 text-ivory sm:px-9">
              <p className="kicker text-royal-gold">{item.department}</p>
              <h1 className="mt-2 font-display text-3xl leading-tight font-bold text-white sm:text-4xl">{item.title}</h1>
              <p className="mt-3 text-sm text-ivory/75">{formatDate(item.date)}</p>
            </div>
            <div className="space-y-4 px-6 py-7 text-base leading-relaxed text-ink/80 sm:px-9">
              <p className="font-semibold text-ink">{item.summary}</p>
              {item.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              <div className="border-t border-line pt-5">
                <Link to="/services" className="btn-primary btn-sm">
                  Find a service
                </Link>
              </div>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
