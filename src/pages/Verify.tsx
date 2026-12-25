import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Flag, Spinner, StatusBadge } from '../components/ui';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';

interface VerifyResult {
  valid: boolean;
  status: string;
  document_number: string;
  title: string;
  doc_type: string;
  holder_minecraft_username: string;
  issued_at: string;
  expires_at: string | null;
  checked_at: string;
}

export default function Verify() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code) {
      setResult(null);
      setNotFound(false);
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setNotFound(false);
    api<VerifyResult>(`/api/verify/${encodeURIComponent(code)}`)
      .then(setResult)
      .catch((err) => {
        if (err?.status === 404) setNotFound(true);
        else setError('The verification service is not available right now. Please try again.');
      })
      .finally(() => setLoading(false));
  }, [code]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) return;
    // Accept either a verification code or a full verification link.
    const fromLink = cleaned.match(/\/verify\/([a-fA-F0-9]+)/);
    navigate(`/verify/${fromLink ? fromLink[1] : cleaned}`);
    setInput('');
  };

  return (
    <div className="container-page py-12">
      <div className="mx-auto max-w-2xl">
        <div className="rounded-2xl border border-line bg-white shadow-lg">
          <div className="hero-pattern flex items-center gap-4 rounded-t-2xl px-6 py-5 text-ivory">
            <div className="rounded-lg bg-white p-2">
              <Flag className="h-11 w-auto" />
            </div>
            <div>
              <p className="kicker text-royal-gold">Immigration and Citizenship Authority</p>
              <h1 className="font-display text-2xl font-bold text-white">Document Verification</h1>
            </div>
          </div>

          <div className="px-6 py-7">
            <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
              <label htmlFor="verify-code" className="sr-only">
                Verification code
              </label>
              <input
                id="verify-code"
                className="input flex-1 font-mono"
                placeholder="Enter the verification code or paste the verification link"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoComplete="off"
              />
              <button type="submit" className="btn-primary">
                Verify document
              </button>
            </form>
            <p className="mt-2 text-xs text-muted">
              The verification code is printed under the QR code on every official document.
            </p>

            <div className="mt-6">
              {!code && (
                <div className="rounded-lg border border-dashed border-line bg-parchment/50 px-5 py-8 text-center text-sm text-muted">
                  Enter a verification code above, or scan the QR code on a document with your phone.
                </div>
              )}
              {loading && <Spinner label="Checking the register…" />}
              {error && <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-4 py-3 text-sm text-royal-burgundy">{error}</div>}
              {notFound && (
                <div role="alert" className="rounded-lg border border-royal-burgundy/30 bg-royal-burgundy-tint px-5 py-5 text-royal-burgundy">
                  <p className="font-display text-lg font-bold">No document matches this code</p>
                  <p className="mt-1 text-sm">
                    This code is not in the National Immigration Register. The document may be false, or the code was copied incorrectly. Check the code and try again.
                  </p>
                </div>
              )}
              {result && (
                <div className="overflow-hidden rounded-xl border border-line">
                  <div className={`px-5 py-4 text-white ${result.valid ? 'bg-royal-green' : 'bg-royal-burgundy'}`}>
                    <p className="flex items-center gap-2 font-display text-lg font-bold">
                      {result.valid ? (
                        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                          <path d="M10 1.7a8.3 8.3 0 100 16.6 8.3 8.3 0 000-16.6zm3.9 6.2l-4.6 5.3a.8.8 0 01-1.2 0L6 10.9a.8.8 0 111.2-1l.9 1 4-4.6a.8.8 0 011.2 1z" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                          <path d="M10 1.7a8.3 8.3 0 100 16.6 8.3 8.3 0 000-16.6zm0 4.1a.9.9 0 01.9.9v4a.9.9 0 01-1.8 0v-4a.9.9 0 01.9-.9zm0 8.4a1.1 1.1 0 110-2.2 1.1 1.1 0 010 2.2z" />
                        </svg>
                      )}
                      {result.valid ? 'Authentic document — currently valid' : 'Document found — not currently valid'}
                    </p>
                    <p className="mt-1 text-sm text-white/85">
                      {result.valid
                        ? 'This document was issued by the Immigration and Citizenship Authority of the Kingdom of Eelam.'
                        : `The register shows this document as ${result.status}. It no longer proves a current status.`}
                    </p>
                  </div>
                  <dl className="grid gap-x-6 gap-y-4 px-5 py-5 sm:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">Document type</dt>
                      <dd className="mt-0.5 font-semibold text-ink">{result.title}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">Document number</dt>
                      <dd className="mt-0.5 font-mono font-semibold text-royal-burgundy">{result.document_number}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">Holder (Minecraft username)</dt>
                      <dd className="mt-0.5 font-semibold text-ink">{result.holder_minecraft_username || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">Current status</dt>
                      <dd className="mt-1">
                        <StatusBadge status={result.status} />
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">Issue date</dt>
                      <dd className="mt-0.5 text-ink">{formatDate(result.issued_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-bold tracking-wider text-muted uppercase">{result.expires_at ? 'Expiry date' : 'Validity'}</dt>
                      <dd className="mt-0.5 text-ink">{result.expires_at ? formatDate(result.expires_at) : 'Permanent'}</dd>
                    </div>
                  </dl>
                  <div className="border-t border-line bg-parchment/60 px-5 py-3 text-xs text-muted">
                    Checked at {formatDateTime(result.checked_at)}. For privacy, this page shows only what is printed on the document: it never shows Discord account details, full names or application data.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
