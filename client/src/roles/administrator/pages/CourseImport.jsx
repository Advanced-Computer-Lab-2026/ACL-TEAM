import { useMemo, useState } from 'react';
import { COLUMNS, TEMPLATE_CSV, validateCourseCsv } from './courseCsv';

// CSV import panel shown inside the course catalogue.
// onImport(courses, { created, updated }) must resolve when saved, or throw.
// TODO(server): the parent's onImport should call POST /api/courses/import.

const MAX_SHOWN = 100;

export default function CourseImport({ existingCodes, onImport, onClose }) {
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const requiredHeaders = useMemo(
    () => COLUMNS.filter((c) => c.required).map((c) => c.header).join(', '),
    []
  );

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    setError('');
    setResult(null);
    if (!file) { setFileName(''); return; }
    setFileName(file.name);
    if (!/\.csv$/i.test(file.name)) {
      setResult({ fileErrors: ['Choose a .csv file.'], rowErrors: [], courses: [] });
      return;
    }
    setResult(validateCourseCsv(await file.text(), existingCodes));
  };

  const hasErrors = !!result && (result.fileErrors.length > 0 || result.rowErrors.length > 0);
  const canImport = !!result && !hasErrors && result.courses.length > 0 && !busy;

  const handleImport = async () => {
    setBusy(true);
    setError('');
    try {
      await onImport(result.courses, { created: result.created, updated: result.updated });
    } catch (err) {
      setError(err?.message || 'The import failed and nothing was saved. Try again.');
      setBusy(false);
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'courses-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card">
      <h2>Import courses from CSV</h2>

      <div className="field">
        <label htmlFor="course-csv">CSV file</label>
        <input id="course-csv" type="file" accept=".csv,text/csv" onChange={handleFile} />
        <p className="field-hint">
          Required columns: {requiredHeaders}. Optional: prerequisites, with several codes
          separated by ;. Course types are core, elective or huma.
        </p>
        <p className="field-hint">
          Existing course codes are updated. New codes are created. If any row is invalid,
          nothing is imported.
        </p>
      </div>

      {result?.fileErrors.length > 0 && (
        <div className="alert alert-error" role="alert">
          <strong>{fileName} can't be read.</strong>
          <ul>
            {result.fileErrors.map((m, i) => <li key={i}>{m}</li>)}
          </ul>
        </div>
      )}

      {result?.rowErrors.length > 0 && (
        <>
          <div className="alert alert-error" role="alert">
            {result.rowErrors.length} {result.rowErrors.length === 1 ? 'error' : 'errors'} found
            in {fileName}. No courses were imported. Fix the file and choose it again.
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Line</th><th>Column</th><th>Problem</th></tr>
              </thead>
              <tbody>
                {result.rowErrors.slice(0, MAX_SHOWN).map((e, i) => (
                  <tr key={i}>
                    <td>{e.line}</td>
                    <td>{e.field}</td>
                    <td>{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.rowErrors.length > MAX_SHOWN && (
            <p className="field-hint">
              Showing the first {MAX_SHOWN} errors. Fix these and upload again to see the rest.
            </p>
          )}
        </>
      )}

      {result && !hasErrors && result.courses.length > 0 && (
        <>
          <div className="alert alert-success" role="status">
            {fileName} is valid: {result.created} to create, {result.updated} to update.
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th><th>Name</th><th>Credits</th><th>Type</th>
                  <th>Faculty/major</th><th>Semester</th><th>Season</th>
                  <th>Prerequisites</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {result.courses.slice(0, MAX_SHOWN).map((c) => {
                  const exists = existingCodes.has(c.code);
                  return (
                    <tr key={c.code}>
                      <td>{c.code}</td>
                      <td>{c.name}</td>
                      <td>{c.creditHours}</td>
                      <td>{c.type}</td>
                      <td>{c.faculty}</td>
                      <td>{c.semester}</td>
                      <td>{c.season}</td>
                      <td>{c.prerequisites.join(', ') || '—'}</td>
                      <td>
                        <span className={'badge ' + (exists ? 'badge-warning' : 'badge-success')}>
                          {exists ? 'Update' : 'New'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {result.courses.length > MAX_SHOWN && (
            <p className="field-hint">
              Showing the first {MAX_SHOWN} of {result.courses.length} courses.
            </p>
          )}
        </>
      )}

      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div className="toolbar">
        <button type="button" className="btn btn-primary" onClick={handleImport} disabled={!canImport}>
          {busy ? 'Importing…' : canImport ? `Import ${result.courses.length} courses` : 'Import'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
          Download template
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  );
}