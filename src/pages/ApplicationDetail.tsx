import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorBanner, PageHeader, SignInRequired, Spinner, StatusBadge } from '../components/ui';
import { ApiError, api, downloadFile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { EVENT_LABELS, fieldLabel, formatDate, formatDateTime } from '../lib/format';
import type { ApplicationDetailData, QuestionDef } from '../lib/types';

function answersFromDetail(detail: ApplicationDetailData): Record<string, string> {
  const map: Record<string, string> = {};
  const questions = detail.service?.questions ?? [];
  for (const q of questions) {
    const found = detail.answers.find((a) => a.question_key === q.key);
    map[q.key] = found?.value ?? (q.type === 'checkbox' ? 'false' : '');
  }
  // Keep answers whose question was removed from the configuration so they are not lost.
  for (const a of detail.answers) {
    if (!(a.question_key in map) && a.value !== null) map[a.question_key] = a.value;
  }
  return map;
}

function payloadFor(questions: QuestionDef[], answers: Record<string, string>) {
  return questions.map((q) => {
    const raw = answers[q.key] ?? '';
    if (q.type === 'checkbox') return { question_key: q.key, value: raw === 'true' ? 'true' : 'false' };
    const trimmed = raw.trim();
    return { question_key: q.key, value: trimmed === '' ? null : trimmed };
  });
}

export default function ApplicationDetail() {
  const { id } = useParams();
  const { me, loading, csrf, refresh } = useAuth();
  const [detail, setDetail] = useState<ApplicationDetailData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{ message: string; details?: unknown } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const load = useCallback(async () => {
    try {
      const data = await api<ApplicationDetailData>(`/api/applications/${id}`);
      setDetail(data);
      setAnswers(answersFromDetail(data));
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) await refresh();
      else if (err instanceof ApiError && err.status === 404) setLoadError('This application was not found, or it does not belong to your account.');
      else setLoadError('The application could not be loaded. Please try again.');
    }
  }, [id, refresh]);

  useEffect(() => {
    if (!loading && me?.authenticated) void load();
  }, [loading, me?.authenticated, load]);

  const service = detail?.service ?? null;
  const questions = useMemo(() => service?.questions ?? [], [service]);

  if (loading) return <Spinner label="Loading application…" />;
  if (!me?.authenticated) return <div className="container-page py-12"><SignInRequired message="Sign in with Discord to view this application." /></div>;

  const token = csrf ?? null;

  if (loadError) {
    return (
      <div className="container-page py-10">
        <ErrorBanner message={loadError} />
        <Link to="/dashboard" className="btn-outline mt-4">Back to dashboard</Link>
      </div>
    );
  }
  if (!detail || !service) return <Spinner label="Loading application…" />;

  const app = detail.application;
  const perms = detail.permissions;
  const isOwner = perms.is_owner;
  const editable = perms.can_edit;
  const uploadName = (uploadId: string) => detail.uploads.find((u) => u.id === uploadId)?.filename ?? 'Uploaded file';

  const saveDraft = async (): Promise<boolean> => {
    setActionError(null);
    setSaving(true);
    try {
      const data = await api<ApplicationDetailData>(`/api/applications/${app.id}/answers`, {
        method: 'PUT',
        csrf: token,
        body: { answers: payloadFor(questions, answers) },
      });
      setDetail(data);
      setAnswers(answersFromDetail(data));
      return true;
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
      else setActionError({ message: 'The draft could not be saved. Please try again.' });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const onSave = async () => {
    setNotice(null);
    if (await saveDraft()) setNotice('Draft saved. You can come back and finish it at any time.');
  };

  const onSubmit = async () => {
    setNotice(null);
    setActionError(null);
    setSubmitting(true);
    try {
      const data = await api<ApplicationDetailData>(`/api/applications/${app.id}/answers`, {
        method: 'PUT',
        csrf: token,
        body: { answers: payloadFor(questions, answers) },
      });
      setDetail(data);
      setAnswers(answersFromDetail(data));
      const submitted = await api<ApplicationDetailData>(`/api/applications/${app.id}/submit`, { method: 'POST', csrf: token });
      setDetail(submitted);
      setAnswers(answersFromDetail(submitted));
      setNotice(
        submitted.application.status === 'submitted'
          ? 'Application submitted. An immigration officer will review it. You will receive a notification and a Discord message when there is news.'
          : 'Your additional information was received and sent back to the reviewing officer.',
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
      else setActionError({ message: 'The application could not be submitted. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const onWithdraw = async () => {
    if (!window.confirm('Withdraw this application? You will not be able to reopen it. You can start a new application later.')) return;
    setActionError(null);
    setNotice(null);
    try {
      const data = await api<ApplicationDetailData>(`/api/applications/${app.id}/withdraw`, { method: 'POST', csrf: token });
      setDetail(data);
      setNotice('The application was withdrawn.');
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
      else setActionError({ message: 'The application could not be withdrawn.' });
    }
  };

  const onUpload = async (question: QuestionDef, file: File | undefined) => {
    if (!file) return;
    setActionError(null);
    setNotice(null);
    if (file.size > 5 * 1024 * 1024) {
      setActionError({ message: 'Files must be 5 MB or smaller.' });
      return;
    }
    setUploadingKey(question.key);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api<{ upload: { id: string; filename: string } }>(`/api/applications/${app.id}/uploads`, {
        method: 'POST',
        csrf: token,
        formData: form,
      });
      const data = await api<ApplicationDetailData>(`/api/applications/${app.id}/answers`, {
        method: 'PUT',
        csrf: token,
        body: { answers: [{ question_key: question.key, value: uploaded.upload.id }] },
      });
      setDetail(data);
      setAnswers(answersFromDetail(data));
      setNotice(`File “${uploaded.upload.filename}” uploaded and attached.`);
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
      else setActionError({ message: 'The file could not be uploaded.' });
      if (fileInputs.current[question.key]) fileInputs.current[question.key]!.value = '';
    } finally {
      setUploadingKey(null);
    }
  };

  const onRemoveUpload = async (question: QuestionDef) => {
    setActionError(null);
    setNotice(null);
    try {
      const data = await api<ApplicationDetailData>(`/api/applications/${app.id}/answers`, {
        method: 'PUT',
        csrf: token,
        body: { answers: [{ question_key: question.key, value: null }] },
      });
      setDetail(data);
      setAnswers(answersFromDetail(data));
      if (fileInputs.current[question.key]) fileInputs.current[question.key]!.value = '';
    } catch (err) {
      if (err instanceof ApiError) setActionError({ message: err.message, details: err.details });
    }
  };

  const renderInput = (q: QuestionDef) => {
    const value = answers[q.key] ?? '';
    const setValue = (v: string) => setAnswers((prev) => ({ ...prev, [q.key]: v }));
    const inputId = `q-${q.key}`;
    const invalid = 'input input-invalid';
    if (q.type === 'textarea') {
      return (
        <textarea
          id={inputId}
          className="input min-h-[110px]"
          value={value}
          maxLength={q.max_length ?? 5000}
          onChange={(e) => setValue(e.target.value)}
          aria-required={q.required}
        />
      );
    }
    if (q.type === 'select') {
      return (
        <select id={inputId} className="input" value={value} onChange={(e) => setValue(e.target.value)} aria-required={q.required}>
          <option value="">Please choose…</option>
          {(q.options ?? []).map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      );
    }
    if (q.type === 'checkbox') {
      return (
        <label htmlFor={inputId} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-parchment/40 px-4 py-3 text-sm">
          <input
            id={inputId}
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[#006A44]"
            checked={value === 'true'}
            onChange={(e) => setValue(e.target.checked ? 'true' : 'false')}
          />
          <span className="text-ink/85">{q.label}</span>
        </label>
      );
    }
    if (q.type === 'file') {
      const current = value && detail.uploads.some((u) => u.id === value) ? value : '';
      return (
        <div className="rounded-lg border border-dashed border-line bg-parchment/40 px-4 py-3.5">
          {current ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                <svg viewBox="0 0 24 24" className="h-4 w-4 text-royal-green" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" strokeLinejoin="round" />
                  <path d="M14 3v5h5" strokeLinejoin="round" />
                </svg>
                {uploadName(current)}
              </span>
              <div className="flex gap-2">
                <button type="button" className="btn-outline btn-sm" onClick={() => downloadFile(`/api/uploads/${current}`, uploadName(current)).catch(() => setActionError({ message: 'The file could not be downloaded.' }))}>
                  Open
                </button>
                <button type="button" className="btn-danger btn-sm" onClick={() => onRemoveUpload(q)}>
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <div className="text-sm text-muted">
              {uploadingKey === q.key ? 'Uploading…' : 'No file attached yet.'}
            </div>
          )}
          <input
            ref={(el) => { fileInputs.current[q.key] = el; }}
            id={inputId}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
            className="mt-2 block w-full text-sm text-ink file:mr-3 file:rounded-lg file:border-0 file:bg-royal-green file:px-3.5 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-royal-green-dark"
            disabled={uploadingKey !== null}
            onChange={(e) => void onUpload(q, e.target.files?.[0])}
          />
          <p className="mt-1.5 text-xs text-muted">PDF, PNG, JPEG or WebP · maximum 5 MB</p>
        </div>
      );
    }
    const type = q.type === 'date' ? 'date' : q.type === 'number' ? 'number' : 'text';
    return (
      <input
        id={inputId}
        type={type}
        className={invalid.replace('input-invalid', '')}
        value={value}
        maxLength={q.max_length ?? 500}
        onChange={(e) => setValue(e.target.value)}
        aria-required={q.required}
        placeholder={q.type === 'discord' ? '@yourdiscord' : q.type === 'minecraft' ? 'MinecraftUsername' : undefined}
      />
    );
  };

  const readOnlyValue = (key: string): string => {
    const question = questions.find((q) => q.key === key);
    const answer = detail.answers.find((a) => a.question_key === key);
    const label = question?.label ?? answer?.question_label ?? fieldLabel(key);
    return label;
  };

  const displayAnswer = (key: string): React.ReactNode => {
    const question = questions.find((q) => q.key === key);
    const answer = detail.answers.find((a) => a.question_key === key);
    const value = answer?.value;
    if (!value) return <span className="text-muted">Not answered</span>;
    if (question?.type === 'checkbox') return value === 'true' ? 'Yes' : 'No';
    if (question?.type === 'file') {
      const file = detail.uploads.find((u) => u.id === value);
      if (!file) return <span className="text-muted">File no longer available</span>;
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

  const answerKeys = Array.from(new Set([...questions.map((q) => q.key), ...detail.answers.map((a) => a.question_key)]));

  return (
    <div className="container-page py-9">
      <PageHeader
        kicker={`Application · ${app.reference}`}
        title={app.service_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={app.status} />
            <span>Created {formatDate(app.created_at)}</span>
            {app.submitted_at && <span>· Submitted {formatDate(app.submitted_at)}</span>}
            {app.decided_at && <span>· Decided {formatDate(app.decided_at)}</span>}
            {detail.renewal_of && (
              <span>
                · Renewal of{' '}
                <Link to={`/applications/${detail.renewal_of.id}`} className="font-semibold text-royal-green underline">
                  {detail.renewal_of.reference}
                </Link>
              </span>
            )}
          </span>
        }
        actions={
          <>
            {isOwner && <Link to="/dashboard" className="btn-outline btn-sm">Back to dashboard</Link>}
            {!isOwner && me.user && me.user.role_level >= 2 && (
              <Link to={`/admin/applications/${app.id}`} className="btn-burgundy btn-sm">
                Open officer review
              </Link>
            )}
          </>
        }
      />

      {notice && <div className="mb-5 rounded-lg border border-royal-green/25 bg-royal-green-tint px-4 py-3 text-sm text-royal-green-dark">{notice}</div>}
      {actionError && (
        <div className="mb-5">
          <ErrorBanner message={actionError.message} details={actionError.details} />
        </div>
      )}
      {!isOwner && (
        <div className="mb-5 rounded-lg border border-royal-gold/60 bg-royal-gold-tint px-4 py-3 text-sm text-ink/85">
          You are viewing this application as an officer. Internal notes and decision tools are in the Officer Area.
        </div>
      )}

      {app.status === 'additional_info_required' && app.info_request && (
        <div className="mb-5 rounded-xl border border-royal-orange/40 bg-royal-orange-tint p-5">
          <p className="kicker text-royal-orange-dark">Action needed · Additional information required</p>
          <p className="mt-2 whitespace-pre-line text-sm text-ink/90">{app.info_request}</p>
          {isOwner && editable && (
            <p className="mt-2 text-sm text-ink/75">Update your answers or attach files below, then press “Submit application” again.</p>
          )}
        </div>
      )}

      {app.status === 'rejected' && app.decision_reason && (
        <div className="mb-5 rounded-xl border border-royal-burgundy/25 bg-royal-burgundy-tint p-5">
          <p className="kicker text-royal-burgundy">Decision · Rejected</p>
          <p className="mt-2 whitespace-pre-line text-sm text-ink/90">{app.decision_reason}</p>
        </div>
      )}

      {app.status === 'approved' && (
        <div className="mb-5 rounded-xl border border-royal-green/25 bg-royal-green-tint p-5">
          <p className="kicker text-royal-green">Decision · Approved {app.decided_at ? `on ${formatDate(app.decided_at)}` : ''}</p>
          {app.decision_reason && <p className="mt-2 whitespace-pre-line text-sm text-ink/85">{app.decision_reason}</p>}
          {detail.documents.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {detail.documents.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => downloadFile(`/api/documents/${doc.id}/download`, `${doc.document_number}.html`).catch(() => setActionError({ message: 'The document could not be downloaded.' }))}
                >
                  Download {doc.title}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">{editable && isOwner ? 'Application form' : 'Submitted information'}</h2>
                <p className="text-xs text-muted">
                  {editable && isOwner ? 'Required questions are marked with an asterisk. Save a draft at any time.' : 'This is the information the Authority is reviewing.'}
                </p>
              </div>
            </div>

            {editable && isOwner ? (
              <div className="space-y-5 p-5 sm:p-6">
                {questions.map((q) => (
                  <div key={q.key}>
                    {q.type !== 'checkbox' && (
                      <label htmlFor={`q-${q.key}`} className="label">
                        {q.label} {q.required && <span className="text-royal-burgundy">*</span>}
                      </label>
                    )}
                    {renderInput(q)}
                    {q.help && <p className="mt-1.5 text-xs text-muted">{q.help}</p>}
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
                  <button type="button" className="btn-outline" onClick={onSave} disabled={saving || submitting}>
                    {saving ? 'Saving…' : 'Save draft'}
                  </button>
                  <button type="button" className="btn-primary" onClick={onSubmit} disabled={saving || submitting || uploadingKey !== null}>
                    {submitting ? 'Submitting…' : 'Submit application'}
                  </button>
                  {perms.can_withdraw && (
                    <button type="button" className="btn-danger ml-auto" onClick={onWithdraw} disabled={submitting}>
                      Withdraw
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <dl className="divide-y divide-line">
                {answerKeys.length === 0 && <p className="px-5 py-6 text-sm text-muted">No answers were recorded for this application.</p>}
                {answerKeys.map((key) => (
                  <div key={key} className="grid gap-1 px-5 py-3.5 sm:grid-cols-[220px_1fr] sm:gap-4">
                    <dt className="text-sm font-semibold text-muted">{readOnlyValue(key)}</dt>
                    <dd className="text-sm break-words text-ink/85">{displayAnswer(key)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {detail.comments.filter((c) => c.visible_to_applicant === 1).length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Messages from the Authority</h2>
              </div>
              <div className="space-y-3 p-5">
                {detail.comments
                  .filter((c) => c.visible_to_applicant === 1)
                  .map((c) => (
                    <div
                      key={c.id}
                      className={`rounded-lg border px-4 py-3 ${
                        c.kind === 'info_request'
                          ? 'border-royal-orange/40 bg-royal-orange-tint'
                          : 'border-royal-green/20 bg-royal-green-tint'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold tracking-wider uppercase text-ink/70">
                          {c.kind === 'info_request' ? 'Request for more information' : 'Message from an immigration officer'}
                        </p>
                        <span className="text-xs text-muted">{formatDateTime(c.created_at)}</span>
                      </div>
                      <p className="mt-1.5 text-sm whitespace-pre-line text-ink/90">{c.body}</p>
                    </div>
                  ))}
              </div>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Progress and history</h2>
            </div>
            <ol className="space-y-0 p-5">
              {detail.events.map((event, index) => (
                <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
                  {index < detail.events.length - 1 && <span className="absolute top-4 left-[7px] h-full w-px bg-line" aria-hidden="true" />}
                  <span className={`relative mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 ${event.event_type === 'approved' ? 'border-royal-green bg-royal-green' : event.event_type === 'rejected' ? 'border-royal-burgundy bg-royal-burgundy' : event.event_type === 'info_requested' ? 'border-royal-orange bg-royal-orange' : 'border-royal-gold bg-white'}`} aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{EVENT_LABELS[event.event_type] ?? event.event_type}</p>
                    <p className="text-xs text-muted">
                      {formatDateTime(event.created_at)}
                      {event.actor_name ? ` · ${event.actor_name}` : ' · System'}
                    </p>
                    {event.note && <p className="mt-1 text-sm whitespace-pre-line text-ink/75">{event.note}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Service conditions</h2>
            </div>
            <div className="space-y-3 p-5 text-sm">
              {service.description && <p className="text-ink/75">{service.description}</p>}
              {service.conditions.length > 0 && (
                <ul className="space-y-1.5 text-ink/80">
                  {service.conditions.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-royal-gold" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              )}
              {app.status === 'approved' && service.category === 'visa' && (
                <p className="rounded-lg bg-parchment px-3 py-2 text-xs text-muted">
                  Your visa expires on its expiry date. The Authority removes the temporary Discord role when it expires, but your citizenship is never affected.
                </p>
              )}
            </div>
          </section>

          {detail.renewals.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Renewals</h2>
              </div>
              <ul className="divide-y divide-line">
                {detail.renewals.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <Link to={`/applications/${r.id}`} className="font-semibold text-royal-green hover:underline">
                      {r.reference}
                    </Link>
                    <StatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {detail.uploads.length > 0 && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">Attached files</h2>
              </div>
              <ul className="divide-y divide-line">
                {detail.uploads.map((u) => (
                  <li key={u.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                    <span className="min-w-0 truncate font-medium text-ink">{u.filename}</span>
                    <button
                      type="button"
                      className="btn-outline btn-sm shrink-0"
                      onClick={() => downloadFile(`/api/uploads/${u.id}`, u.filename).catch(() => setActionError({ message: 'The file could not be downloaded.' }))}
                    >
                      Download
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

// Unused helper kept close to status logic for future read-only views.
