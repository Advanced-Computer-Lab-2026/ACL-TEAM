import { useState } from 'react';
import { Card, Button, Field, Table, Alert, Badge } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

// Req 24 - Administrator (Member 6): copy a previous term's course offerings into a target
// term as unpublished drafts. Shown from OfferingManagement.jsx.
// The admin previews first (nothing is created), then confirms the copy.

const SEASONS = ['Winter', 'Spring', 'Summer'];

function Flags({ row }) {
  const flags = [...(row.clashes || []), ...(row.warnings || [])];
  if (row.reason) return <span className="text-muted">Already offered</span>;
  if (!flags.length) return <span className="text-muted">None</span>;
  return <ul className="list-compact m-0">{flags.map((f) => <li key={f}>{f}</li>)}</ul>;
}

function Report({ report }) {
  const rows = [
    ...report.created.map((r) => ({ ...r, key: r.code })),
    ...report.skipped.map((r) => ({ ...r, key: `skipped-${r.code}` })),
  ];
  const columns = [
    { key: 'course', header: 'Course', render: (r) => <><strong>{r.code}</strong> {r.name}</> },
    { key: 'slots', header: 'Slots', render: (r) => (r.reason ? '—' : r.slots) },
    {
      key: 'result', header: report.dryRun ? 'Will be' : 'Result',
      render: (r) => (r.reason
        ? <Badge>Skipped</Badge>
        : <Badge tone={r.clashes.length || r.warnings.length ? 'warning' : 'success'}>
            {report.dryRun ? 'Copied as draft' : 'Draft created'}
          </Badge>),
    },
    { key: 'flags', header: 'Needs review', render: (r) => <Flags row={r} /> },
  ];
  return <Table columns={columns} rows={rows.map((r) => ({ ...r, id: r.key }))} />;
}

export default function DuplicateOfferings({ terms, defaultTargetId, onCopied, onClose }) {
  const toast = useToast();
  const years = [...new Set(terms.map((t) => t.academicYear))].sort().reverse();
  const [values, setValues] = useState({
    sourceAcademicYear: years[1] || years[0] || '',
    sourceSeason: 'Winter',
    targetTerm: defaultTargetId || terms[0]?._id || '',
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  // Any change to the choice makes an old preview stale
  const onChange = (e) => {
    setValues((v) => ({ ...v, [e.target.name]: e.target.value }));
    setErrors((errs) => ({ ...errs, [e.target.name]: undefined }));
    setPreview(null);
    setResult(null);
    setError('');
  };

  const run = async (dryRun) => {
    setBusy(true);
    setError('');
    setErrors({});
    try {
      const { data } = await api.post('/offerings/duplicate', { ...values, dryRun });
      if (dryRun) {
        setPreview(data);
      } else {
        setPreview(null);
        setResult(data);
        if (data.created.length) toast.success(data.message);
        else toast.error(data.message);
        onCopied(data.target.id);
      }
    } catch (err) {
      setErrors(err.response?.data?.errors || {});
      setError(getErrorMessage(err, 'Could not copy the course offerings'));
      if (!dryRun) toast.error(getErrorMessage(err, 'Could not copy the course offerings'));
    } finally {
      setBusy(false);
    }
  };

  const toCopy = preview?.created.length || 0;

  return (
    <Card title="Copy offerings from a previous term">
      <p className="field-hint">
        Copies each course's instructors, eligible groups and lecture, tutorial and lab groups (days, times, rooms and
        capacities) as unpublished drafts. Students, assignments and publication status are not copied, and courses
        already offered in the target term are skipped.
      </p>

      <div className="toolbar align-start">
        <Field as="select" name="sourceAcademicYear" label="Copy from academic year" value={values.sourceAcademicYear}
               onChange={onChange} error={errors.sourceAcademicYear}>
          {years.length === 0 && <option value="">No terms yet</option>}
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Field>
        <Field as="select" name="sourceSeason" label="Season" value={values.sourceSeason} onChange={onChange} error={errors.sourceSeason}>
          {SEASONS.map((s) => <option key={s}>{s}</option>)}
        </Field>
        <Field as="select" name="targetTerm" label="Into target term" value={values.targetTerm} onChange={onChange} error={errors.targetTerm}>
          {terms.map((t) => <option key={t._id} value={t._id}>{t.name} {t.academicYear}</option>)}
        </Field>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {!preview && !result && (
        <div className="toolbar">
          <Button loading={busy} onClick={() => run(true)} disabled={busy || !values.sourceAcademicYear || !values.targetTerm}>
            {busy ? 'Checking…' : 'Preview copy'}
          </Button>
          <Button variant="danger" onClick={onClose} disabled={busy}>Cancel</Button>
        </div>
      )}

      {preview && (
        <>
          <Alert kind={toCopy ? 'info' : 'warning'}>
            {preview.message}.
            {preview.skipped.length > 0 && ` ${preview.skipped.length} already offered there will be skipped.`}
            {preview.flagged > 0 && ` ${preview.flagged} need review after copying (clashes or season).`}
            {' '}Nothing has been copied yet.
          </Alert>
          <Report report={preview} />
          <div className="toolbar mt-3">
            <Button loading={busy} onClick={() => run(false)} disabled={busy || !toCopy}>
              {busy ? 'Copying…' : `Copy ${toCopy} offering${toCopy === 1 ? '' : 's'} as drafts`}
            </Button>
            <Button variant="secondary" onClick={() => setPreview(null)} disabled={busy}>Change selection</Button>
            <Button variant="danger" onClick={onClose} disabled={busy}>Cancel</Button>
          </div>
        </>
      )}

      {result && (
        <>
          <Alert kind={result.created.length ? 'success' : 'warning'}>
            {result.message}.
            {result.created.length > 0 && ' Review them in the list below, fix any flagged clashes, then publish them before scheduling.'}
          </Alert>
          <Report report={result} />
          <div className="toolbar mt-3">
            <Button variant="secondary" onClick={onClose}>Done</Button>
          </div>
        </>
      )}
    </Card>
  );
}
