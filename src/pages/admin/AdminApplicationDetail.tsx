import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AdminLayout } from '../../components/Layout';
import { ErrorBanner, SignInRequired, Spinner, StatusBadge } from '../../components/ui';
import { ApiError, api, downloadFile } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { EVENT_LABELS, fieldLabel, formatDate, formatDateTime } from '../../lib/format';
import type { ApplicationDetailData, QuestionDef } from '../../lib/types';

type Mode = 'approve' | 'reject' | 'request_info';

const MODE_TITLES: Record<Mode, string> = {
  approve: 'Approve application',
  reject: 'Reject application',
  request_info: 'Request additional information',
};

export default function AdminApplicationDetail() {
  const { id } = useParams();
  const { me, loading, csrf, refresh, isOfficer } = useAuth();
  const [detail, setDetail] = useState<ApplicationDetailData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ message: string; details?: unknown } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'green' | 'gold'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [decisionText, setDecisionText] = useState('');
  const [validity, setValidity] = useState('');
  const [composerMode, setComposerMode] = useState<'note' | 'message'>('note');
  const [composerText, setComposerText] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api<ApplicationDetailData>(`/api/admin/applications/${id}`);
      setDetail(data);
      setLoadError(null);
      const svc = data.service;
      if (svc && svc.category !== 'citizenship' && svc.category !== 'residency' && svc.validity_days !== null) {
        const days = data.application.renewal_of_application_id ? svc.renewal_validity_days ?? svc.validity_days : svc.validity_days;
        setValidity(days ? String(days) : '');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await refresh();
      else if (err instanceof ApiError && err.status === 404) setLoadError('Application not found.');
      else if (err instanceof ApiError && err.status === 403) setLoadError('You do not have permission to open this application.');
      else setLoadError('The application could not be loaded.');
    }
  }, [id, refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated && isOfficer) void load();
  }, [loading, me?.authenticated, isOfficer, load]);

  if (loading) return <Spinner />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to open the officer area." /></div>;
  if (!isOfficer) {
    return (
      <AdminLayout title="Application">
        <div className="card mx-auto max-w-lg p-8 text-center">
          <h2 className="font-display text-2xl font-bold text-royal-burgundy">Access restricted</h2>
          <p className="mt-2 text-sm text-muted">Officer permissions are required (level 2 or higher).</p>
          <Link to="/dashboard" className="btn-primary mt-5">Back to my dashboard</Link>
        </div>
      </AdminLayout>
    );
  }
  if (loadError) {
    return (
      <AdminLayout title="Application">
        <ErrorBanner message={loadError} />
        <Link to="/admin" className="btn-outline mt-4">Back to applications</Link>
      </AdminLayout>
    );
  }
  if (!detail) return <AdminLayout title="Application"><Spinner label="Loading application…" /></AdminLayout>;

  const app = detail.application;
  const service = detail.service;
  const perms = detail.permissions;
  const applicant = detail.applicant;
  const record = applicant?.record ?? detail.sync_state ?? null;

  const call = async (label: string, fn: () => Promise<ApplicationDetailData>, success: string | ((data: ApplicationDetailData) => { tone: 'green' | 'gold'; text: string })) => {
    setBusy(label);
    setActionError(null);
    setNotice(null);
    try {
      const data = await fn();
      setDetail(data);
      setNotice(typeof success === 'function' ? success(data) : { tone: 'green', text: success });
      return true;
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
      else setActionError({ message: 'The action failed. Please try again.' });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const startReview = () => call('review', () => api(`/api/admin/applications/${app.id}/review`, { method: 'POST', csrf }), 'Review started. The application is now Under Review.');

  const submitDecision = async () => {
    if (!mode) return;
    if (mode === 'approve' || mode === 'reject') {
      if (decisionText.trim().length < 3) {
        setActionError({ message: 'Record a reason for the decision (at least 3 characters).' });
        return;
      }
      let validityDays: number | null = null;
      if (mode === 'approve' && service && service.category !== 'citizenship' && service.category !== 'residency' && service.validity_days !== null) {
        const max = service.max_validity_days ?? service.validity_days ?? 3650;
        validityDays = Number(validity);
        if (!Number.isInteger(validityDays) || validityDays < 1 || validityDays > max) {
          setActionError({ message: `The validity period must be a whole number of days between 1 and ${max}.` });
          return;
        }
      }
      const ok = await call(
        'decision',
        () =>
          api<ApplicationDetailData>(`/api/admin/applications/${app.id}/decision`, {
            method: 'POST',
            csrf,
            body: { decision: mode, reason: decisionText.trim(), validity_days: mode === 'approve' ? validityDays : null },
          }),
        (data) => {
          if (mode === 'reject') return { tone: 'green' as const, text: 'Application rejected. The applicant was notified and the decision is in the audit log.' };
          const sync = data.decision_result?.discord_sync;
          if (!sync) return { tone: 'green' as const, text: 'Application approved. The official document was issued.' };
          if (sync.status === 'done') return { tone: 'green' as const, text: 'Application approved. The official document was issued and the Discord role was synced.' };
          return {
            tone: 'gold' as const,
            text: `Application approved and the document was issued, but the Discord role sync did not finish (${sync?.status ?? 'unknown'}). Use “Retry Discord sync” on the applicant card; the approval stays valid.`,
          };
        },
      );
      if (ok) {
        setMode(null);
        setDecisionText('');
      }
      return;
    }
    if (decisionText.trim().length < 5) {
      setActionError({ message: 'Describe what information you need (at least 5 characters).' });
      return;
    }
    const ok = await call(
      'decision',
      () => api(`/api/admin/applications/${app.id}/request-info`, { method: 'POST', csrf, body: { message: decisionText.trim() } }),
      'Additional information requested. The applicant was notified on the website and by Discord DM.',
    );
    if (ok) setMode(null);
  };

  const retrySync = async () => {
    setBusy('sync');
    setActionError(null);
    setNotice(null);
    try {
      const res = await api<{ result: { status: string; error: string | null }; sync_state: { discord_sync_status: string } }>(`/api/admin/users/${app.user_id}/retry-sync`, {
        method: 'POST',
        csrf,
      });
      await load();
      if (res.result.status === 'done') setNotice({ tone: 'green', text: 'Discord roles were synced successfully.' });
      else setNotice({ tone: 'gold', text: `The sync is still not complete: ${res.result.error ?? res.result.status}` });
    } catch (err) {
      setActionError({ message: err instanceof ApiError ? err.message : 'The sync could not be retried.' });
    } finally {
      setBusy(null);
    }
  };

  const sendComposer = async () => {
    if (composerText.trim().length === 0) {
      setActionError({ message: 'Write a note or message first.' });
      return;
    }
    const ok = await call(
      'composer',
      () => api(`/api/admin/applications/${app.id}/notes`, { method: 'POST', csrf, body: { body: composerText.trim(), internal: composerMode === 'note' } }),
      composerMode === 'note' ? 'Internal note added. Applicants cannot see it.' : 'Message sent to the applicant (website notification and Discord DM).',
    );
    if (ok) setComposerText('');
  };

  const answerKeys = Array.from(new Set([...(service?.questions ?? []).map((q) => q.key), ...detail.answers.map((a) => a.question_key)]));
  const questionFor = (key: string): QuestionDef | undefined => service?.questions.find((q) => q.key === key);

  const renderAnswer = (key: string) => {
    const q = questionFor(key);
    const answer = detail.answers.find((a) => a.question_key === key);
    const value = answer?.value;
    if (!value) return <span className="text-muted">Not answered</span>;
    if (q?.type === 'checkbox') return value === 'true' ? 'Yes' : 'No';
    if (q?.type === 'file') {
      const file = detail.uploads.find((u) => u.id === value);
      if (!file) return <span className="text-muted">Upload not found</span>;
      return (
        <button
          type="button"
          className="font-semibold text-royal-green underline underline-offset-2"
          onClick={() => downloadFile(`/api/uploads/${file.id}`, file.filename).catch(() => setActionError({ message: 'The file could not be downloaded.' }))}
        >
          {file.filename}
        </button>
      );
    }
    return <span className="whitespace-pre-line">{value}</span>;
  };

  const canDecide = perms.can_decide;
  const blockedReason = perms.is_owner
    ? 'You cannot review or decide your own application. Another authorised officer must handle it.'
    : perms.officer_level < perms.min_reviewer_level
      ? `This is a sensitive application. It needs a Senior Officer (level 3) or the King (level ${perms.min_reviewer_level}).`
      : ['approved', 'rejected', 'withdrawn', 'expired'].includes(app.status)
        ? 'This application has already been decided or closed.'
        : null;

  return (
    <AdminLayout title={`Application ${app.reference}`} actions={<Link to="/admin" className="btn btn-sm border border-white/35 bg-white/10 text-white hover:bg-white/20">Back to list</Link>}>
      {notice && (
        <div className={`mb-4 rounded-lg border px-4 py-3 text-sm ${notice.tone === 'green' ? 'border-royal-green/25 bg-royal-green-tint text-royal-green-dark' : 'border-royal-gold/60 bg-royal-gold-tint text-ink/90'}`}>
          {notice.text}
        </div>
      )}
      {actionError && <div className="mb-4"><ErrorBanner message={actionError.message} details={actionError.details} /></div>}

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        {/* Left: application content */}
        <div className="space-y-6">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{app.service_name}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="font-mono">{app.reference}</span>
                  <StatusBadge status={app.status} />
                  <span className="capitalize">{app.service_category}</span>
                  {detail.renewal_of && <span>· renewal of {detail.renewal_of.reference}</span>}
                  {app.has_snapshot && <span>· form answers frozen at submission</span>}
                </p>
              </div>
              <div className="text-right text-xs text-muted">
                <p>Created {formatDate(app.created_at)}</p>
                {app.submitted_at && <p>Submitted {formatDateTime(app.submitted_at)}</p>}
                {app.decided_at && <p>Decided {formatDateTime(app.decided_at)}</p>}
              </div>
            </div>
            {service && (
              <div className="border-b border-line bg-parchment/40 px-5 py-4 text-sm">
                <p className="text-xs font-bold tracking-wider text-royal-green uppercase">Requirements as submitted</p>
                <ul className="mt-1.5 grid gap-1 text-ink/75 sm:grid-cols-2">
                  {service.eligibility.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <dl className="divide-y divide-line">
              {answerKeys.map((key) => (
                <div key={key} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[230px_1fr] sm:gap-4">
                  <dt className="text-sm font-semibold text-muted">{questionFor(key)?.label ?? detail.answers.find((a) => a.question_key === key)?.question_label ?? fieldLabel(key)}</dt>
                  <dd className="text-sm break-words text-ink/85">{renderAnswer(key)}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Notes and messages</h2>
              <span className="text-xs text-muted">Internal notes stay hidden from the applicant</span>
            </div>
            <div className="space-y-3 p-5">
              {detail.comments.length === 0 && <p className="text-sm text-muted">No notes or messages yet.</p>}
              {detail.comments.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-lg border px-4 py-3 ${
                    c.kind === 'internal_note'
                      ? 'border-royal-burgundy/25 bg-royal-burgundy-tint/60'
                      : c.kind === 'info_request'
                        ? 'border-royal-orange/40 bg-royal-orange-tint'
                        : 'border-royal-green/20 bg-royal-green-tint'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-bold tracking-wider uppercase text-ink/70">
                      {c.kind === 'internal_note' ? (
                        <span className="badge bg-royal-burgundy text-white">Internal note</span>
                      ) : c.kind === 'info_request' ? (
                        <span className="badge bg-royal-orange text-white">Information request</span>
                      ) : (
                        <span className="badge bg-royal-green text-white">Message to applicant</span>
                      )}
                      <span className="font-normal normal-case">{c.author_name ? `by ${c.author_name}` : ''}</span>
                    </p>
                    <span className="text-xs font-normal text-muted">{formatDateTime(c.created_at)}</span>
                  </div>
                  <p className="mt-2 text-sm whitespace-pre-line text-ink/90">{c.body}</p>
                </div>
              ))}
            </div>
            <div className="border-t border-line bg-parchment/40 p-5">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setComposerMode('note')} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${composerMode === 'note' ? 'bg-royal-burgundy text-white' : 'bg-white text-ink/70 ring-1 ring-line hover:bg-royal-burgundy-tint'}`}>
                  Internal note
                </button>
                <button type="button" onClick={() => setComposerMode('message')} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${composerMode === 'message' ? 'bg-royal-green text-white' : 'bg-white text-ink/70 ring-1 ring-line hover:bg-royal-green-tint'}`}>
                  Message applicant
                </button>
              </div>
              <label htmlFor="composer" className="sr-only">{composerMode === 'note' ? 'Internal note' : 'Message to applicant'}</label>
              <textarea
                id="composer"
                className="input min-h-[90px]"
                placeholder={composerMode === 'note' ? 'Write an internal note for other officers…' : 'Write a message to the applicant (also sent as a Discord DM when possible)…'}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                maxLength={5000}
              />
              <div className="mt-2 flex justify-end">
                <button type="button" className={composerMode === 'note' ? 'btn-burgundy btn-sm' : 'btn-primary btn-sm'} disabled={busy !== null} onClick={sendComposer}>
                  {busy === 'composer' ? 'Sending…' : composerMode === 'note' ? 'Add internal note' : 'Send message'}
                </button>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">History</h2>
            </div>
            <ol className="p-5">
              {detail.events.map((event, index) => (
                <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {index < detail.events.length - 1 && <span className="absolute top-4 left-[7px] h-full w-px bg-line" aria-hidden="true" />}
                  <span className="relative mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-royal-gold bg-white" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {EVENT_LABELS[event.event_type] ?? event.event_type}
                      {event.actor_name ? <span className="font-normal text-muted"> · {event.actor_name}</span> : <span className="font-normal text-muted"> · System</span>}
                    </p>
                    <p className="text-xs text-muted">{formatDateTime(event.created_at)}</p>
                    {event.note && <p className="mt-1 text-sm whitespace-pre-line text-ink/75">{event.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {detail.documents.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Issued documents</h2>
              </div>
              <ul className="divide-y divide-line">
                {detail.documents.map((doc) => (
                  <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-semibold text-ink">{doc.title} <StatusBadge status={doc.status} /></p>
                      <p className="text-xs text-muted">
                        <span className="font-mono">{doc.document_number}</span> · issued {formatDate(doc.issued_at)}
                        {doc.expires_at ? ` · expires ${formatDate(doc.expires_at)}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-outline btn-sm"
                      onClick={() => downloadFile(`/api/documents/${doc.id}/download`, `${doc.document_number}.html`).catch(() => setActionError({ message: 'The document could not be downloaded.' }))}
                    >
                      Download
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* Right: applicant + decisions */}
        <div className="space-y-6">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Applicant</h2>
              <Link to={`/admin/register/${app.user_id}`} className="btn-ghost btn-sm">Register record</Link>
            </div>
            <div className="space-y-2.5 p-5 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted">Minecraft username</span>
                <span className="font-semibold text-ink">{applicant?.profile?.minecraft_username ?? '—'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Full name</span>
                <span className="text-right font-semibold text-ink">{applicant?.profile?.full_name ?? '—'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Discord</span>
                <span className="text-right font-semibold text-ink">
                  @{applicant?.user.discord_username}
                  <span className="block font-mono text-[11px] font-normal text-muted">{applicant?.user.discord_user_id}</span>
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Register ID</span>
                <span className="font-mono text-xs font-semibold text-ink">{applicant?.record?.internal_id ?? '—'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Citizenship</span>
                <span className="font-semibold text-ink">{applicant?.record?.citizenship_status === 'citizen' ? 'Citizen' : 'None'}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Residency</span>
                <span className="font-semibold text-ink">{applicant?.record?.residency_status === 'permanent_resident' ? 'Permanent Resident' : 'None'}</span>
              </div>
              <div className="rounded-lg border border-line bg-parchment/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold tracking-wider text-muted uppercase">Discord role sync</span>
                  <StatusBadge status={record?.discord_sync_status ?? 'not_required'} />
                </div>
                {record?.discord_sync_error && <p className="mt-2 text-xs leading-snug text-royal-burgundy">{record.discord_sync_error}</p>}
                <p className="mt-1 text-[11px] text-muted">
                  {record?.discord_synced_at ? `Last successful sync ${formatDateTime(record.discord_synced_at)}` : 'No successful sync recorded yet.'}
                </p>
                <button type="button" className="btn-outline btn-sm mt-2.5 w-full" disabled={busy !== null} onClick={retrySync}>
                  {busy === 'sync' ? 'Syncing…' : 'Retry Discord sync'}
                </button>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Review and decision</h2>
              <StatusBadge status={app.status} />
            </div>
            <div className="space-y-4 p-5">
              {app.status === 'submitted' && perms.can_review && (
                <button type="button" className="btn-primary w-full" disabled={busy !== null} onClick={startReview}>
                  {busy === 'review' ? 'Starting…' : 'Start review'}
                </button>
              )}

              {canDecide ? (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <button type="button" className={`btn btn-sm ${mode === 'approve' ? 'bg-royal-green text-white' : 'border border-royal-green text-royal-green hover:bg-royal-green-tint'}`} onClick={() => { setMode(mode === 'approve' ? null : 'approve'); setActionError(null); }}>
                      Approve
                    </button>
                    <button type="button" className={`btn btn-sm ${mode === 'reject' ? 'bg-royal-burgundy text-white' : 'border border-royal-burgundy text-royal-burgundy hover:bg-royal-burgundy-tint'}`} onClick={() => { setMode(mode === 'reject' ? null : 'reject'); setActionError(null); }}>
                      Reject
                    </button>
                    <button type="button" className={`btn btn-sm ${mode === 'request_info' ? 'bg-royal-gold text-ink' : 'border border-royal-gold text-royal-gold-dark hover:bg-royal-gold-tint'}`} onClick={() => { setMode(mode === 'request_info' ? null : 'request_info'); setActionError(null); }}>
                      Ask for info
                    </button>
                  </div>

                  {mode && (
                    <div className="space-y-3 rounded-lg border border-line bg-parchment/50 p-4">
                      <p className="text-sm font-semibold text-ink">{MODE_TITLES[mode]}</p>
                      {mode === 'approve' && service && service.category !== 'citizenship' && service.category !== 'residency' && service.validity_days !== null && (
                        <div>
                          <label htmlFor="validity" className="label">Validity (days)</label>
                          <input id="validity" type="number" min={1} max={service.max_validity_days ?? service.validity_days ?? 3650} className="input" value={validity} onChange={(e) => setValidity(e.target.value)} />
                          <p className="mt-1 text-xs text-muted">
                            Standard: {service.validity_days} days{service.renewal_validity_days ? ` · renewal: ${service.renewal_validity_days} days` : ''} · maximum {service.max_validity_days ?? service.validity_days} days
                          </p>
                        </div>
                      )}
                      {mode === 'approve' && service && (service.category === 'citizenship' || service.category === 'residency' || service.validity_days === null) && (
                        <p className="text-xs text-muted">
                          {service.category === 'citizenship'
                            ? 'Approval grants permanent citizenship and issues a Certificate of Citizenship.'
                            : service.category === 'residency'
                              ? `Approval grants Permanent Residency${service.review_period_months ? ` with a review due after ${service.review_period_months} months` : ''} and issues a Certificate of Permanent Residency.`
                              : 'Approval issues the official document for this service.'}
                        </p>
                      )}
                      <div>
                        <label htmlFor="decision-text" className="label">
                          {mode === 'request_info' ? 'What information do you need?' : 'Reason for the decision (recorded in the audit log)'}
                        </label>
                        <textarea
                          id="decision-text"
                          className="input min-h-[100px]"
                          value={decisionText}
                          onChange={(e) => setDecisionText(e.target.value)}
                          maxLength={2000}
                          placeholder={mode === 'approve' ? 'e.g. Requirements verified; application in order.' : mode === 'reject' ? 'e.g. The stated purpose does not meet the visa conditions.' : 'e.g. Please describe your business activity in more detail.'}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button type="button" className="btn-primary btn-sm flex-1" disabled={busy !== null} onClick={submitDecision}>
                          {busy === 'decision' ? 'Working…' : mode === 'approve' ? 'Confirm approval' : mode === 'reject' ? 'Confirm rejection' : 'Send request'}
                        </button>
                        <button type="button" className="btn-ghost btn-sm" onClick={() => setMode(null)} disabled={busy !== null}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="rounded-lg border border-line bg-parchment/60 px-3.5 py-3 text-sm text-ink/75">{blockedReason ?? 'No decision is possible right now.'}</p>
              )}
            </div>
          </section>

          {detail.sync_jobs && detail.sync_jobs.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Discord sync log</h2>
              </div>
              <ul className="divide-y divide-line">
                {detail.sync_jobs.map((job) => (
                  <li key={job.id} className="px-5 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{job.kind === 'reconcile_roles' ? 'Role sync' : 'Direct message'}</span>
                      <StatusBadge status={job.status} />
                    </div>
                    <p className="mt-1 text-muted">
                      {formatDateTime(job.created_at)} · attempts {job.attempts}/{job.max_attempts}
                    </p>
                    {job.last_error && <p className="mt-1 leading-snug text-royal-burgundy">{job.last_error}</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </AdminLayout>
  );
}
