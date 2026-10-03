import { useMemo, useState } from 'react';
import { PageHeader, EmptyState } from '../../../ui';
import CourseImport from './CourseImport';

// Req 18, 19, 20, 21 - Administrator
// UI-first: the catalogue is local state for now.
// TODO(server): load with GET /api/courses and save imports with POST /api/courses/import.

export default function Courses() {
  const [courses, setCourses] = useState([]);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState('');

  const existingCodes = useMemo(() => new Set(courses.map((c) => c.code)), [courses]);

  const handleImport = async (incoming, summary) => {
    // Upsert by course code, so re-importing never creates duplicates.
    setCourses((prev) => {
      const byCode = new Map(prev.map((c) => [c.code, c]));
      incoming.forEach((c) => byCode.set(c.code, c));
      return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
    });
    setImporting(false);
    setNotice(`Import complete: ${summary.created} created, ${summary.updated} updated.`);
  };

  return (
    <>
      <PageHeader title="Course catalogue" />

      {notice && <div className="alert alert-success" role="status">{notice}</div>}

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

      {courses.length === 0 ? (
        <EmptyState>No courses yet. Import a CSV file to add several at once.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th><th>Name</th><th>Credits</th><th>Type</th>
                <th>Faculty/major</th><th>Semester</th><th>Season</th><th>Prerequisites</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.code}>
                  <td>{c.code}</td>
                  <td>{c.name}</td>
                  <td>{c.creditHours}</td>
                  <td>{c.type}</td>
                  <td>{c.faculty}</td>
                  <td>{c.semester}</td>
                  <td>{c.season}</td>
                  <td>{c.prerequisites.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}