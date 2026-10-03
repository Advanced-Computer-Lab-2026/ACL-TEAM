import { useCallback, useEffect, useMemo, useState } from 'react';
import { PageHeader, EmptyState } from '../../../ui';
import CourseImport from './CourseImport';

// Req 18, 19, 20, 21 - Administrator
// TODO: if your project has an api helper (axios instance, fetch wrapper that adds the
// auth token), use it here instead of fetch.
const API = '/api/courses';

async function request(url, options) {
  const res = await fetch(url, { credentials: 'include', ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const count = body.rowErrors?.length || 0;
    const detail = count ? ` (${count} row ${count === 1 ? 'error' : 'errors'}; check the file and upload it again)` : '';
    throw new Error((body.message || `Request failed (HTTP ${res.status}).`) + detail);
  }
  return body;
}

export default function Courses() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  const loadCourses = useCallback(async () => {
    try {
      setCourses(await request(API));
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadCourses(); }, [loadCourses]);

  const existingCodes = useMemo(() => new Set(courses.map((c) => c.code)), [courses]);

  const handleImport = async (csv) => {
    const out = await request(`${API}/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csv }),
    });
    await loadCourses();
    setImporting(false);
    setNotice(`Import complete: ${out.created} created, ${out.updated} updated.`);
  };

  const handleDelete = async (course) => {
    if (!window.confirm(`Delete ${course.code} (${course.name})? This cannot be undone.`)) return;
    setNotice('');
    setActionError('');
    setDeletingId(course._id);
    try {
      await request(`${API}/${course._id}`, { method: 'DELETE' });
      await loadCourses();
      setNotice(`${course.code} was deleted.`);
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <PageHeader title="Course catalogue" />

      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {loadError && <div className="alert alert-error" role="alert">{loadError}</div>}
      {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}

      {!importing && (
        <div className="toolbar">
          <button type="button" className="btn btn-primary" onClick={() => { setNotice(''); setImporting(true); }}>
            Import from CSV
          </button>
        </div>
      )}

      {importing && (
        <CourseImport
          existingCodes={existingCodes}
          onImport={handleImport}
          onClose={() => setImporting(false)}
        />
      )}

      {loading ? (
        <EmptyState>Loading courses…</EmptyState>
      ) : courses.length === 0 ? (
        <EmptyState>No courses yet. Import a CSV file to add several at once.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th><th>Name</th><th>Credits</th><th>Type</th>
                <th>Faculty/major</th><th>Semester</th><th>Season</th><th>Prerequisites</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c._id || c.code}>
                  <td>{c.code}</td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>{c.type}</td>
                  <td>{[c.faculty, ...(c.majors || [])].filter(Boolean).join(' / ')}</td>
                  <td>{c.recommendedSemester ?? '—'}</td>
                  <td>{(c.offeringSeason || []).join(', ')}</td>
                  <td>{(c.prerequisites || []).join(', ') || '—'}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => handleDelete(c)}
                      disabled={deletingId === c._id}
                    >
                      {deletingId === c._id ? 'Deleting…' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}