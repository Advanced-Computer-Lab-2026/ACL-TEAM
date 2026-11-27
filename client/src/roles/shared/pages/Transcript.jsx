import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, EmptyState, Card, Field, Button, Alert, Table, PageLoader } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../api';
import { ROLE_PATHS } from '../../roleConfig';

const errMsg = (err, fallback) => err.response?.data?.message || fallback;
const resultLabels = { passed: 'Passed', failed: 'Failed', unattended: 'Unattended', in_progress: 'In progress' };
const columns = [
  { key: 'code', header: 'Course' },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credit hours' },
  { key: 'result', header: 'Result', render: (course) => resultLabels[course.result] || 'Not recorded' },
  { key: 'grade', header: 'Grade', render: (course) => course.result === 'in_progress' ? 'Pending' : course.grade || 'Not recorded' },
  { key: 'numericGrade', header: 'Numeric grade', render: (course) => course.result === 'in_progress' ? 'Pending' : course.numericGrade?.toFixed(1) ?? 'Not recorded' },
  { key: 'firstMakeupGrade', header: 'First makeup', render: (course) => course.firstMakeupGrade || '—' },
  { key: 'secondMakeupGrade', header: 'Second makeup', render: (course) => course.secondMakeupGrade || '—' },
];

// Req 55, 56 - Advising Student, Advisor, Coordinator
export default function Transcript() {
  const { user } = useAuth();
  const { studentId: paramKey } = useParams(); // advisor / coordinator route
  const isStudent = ['Normal Student', 'Advising Student'].includes(user.role);

  const [lookup, setLookup] = useState('');
  const [key, setKey] = useState(paramKey || '');
  const [student, setStudent] = useState(null);
  const [years, setYears] = useState([]);
  const [year, setYear] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => { if (paramKey) setKey(paramKey); }, [paramKey]);

  // Load the attended years. Students send no "student" parameter: the server uses the logged-in user.
  useEffect(() => {
    if (!isStudent && !key) return;
    let cancelled = false;
    (async () => {
      setError('');
      setTranscript(null);
      setStudent(null);
      setYears([]);
      setYear('');
      setLoading(true);
      try {
        const { data } = await api.get('/transcripts/years', {
          params: isStudent ? {} : { student: key },
        });
        if (cancelled) return;
        setStudent(data.student);
        setYears(data.years);
        if (data.years.length) setYear(data.years[0]);
        else setError('This student has no recorded courses yet.');
      } catch (err) {
        if (cancelled) return;
        setStudent(null);
        setError(errMsg(err, 'Could not load the academic years'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isStudent, key]);

  // Load the transcript for the chosen year.
  useEffect(() => {
    if (!year || !student) return;
    let cancelled = false;
    (async () => {
      setError('');
      setTranscript(null);
      setLoading(true);
      try {
        const { data } = await api.get('/transcripts', {
          params: { academicYear: year, ...(isStudent ? {} : { student: student.id }) },
        });
        if (!cancelled) setTranscript(data);
      } catch (err) {
        if (cancelled) return;
        setTranscript(null);
        setError(errMsg(err, 'Could not load the transcript'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [year, student, isStudent]);

  const search = (e) => {
    e.preventDefault();
    if (lookup.trim()) setKey(lookup.trim());
  };

  const downloadPdf = async () => {
    setError('');
    setDownloading(true);
    try {
      const res = await api.get('/transcripts/pdf', {
        params: { academicYear: year, ...(isStudent ? {} : { student: student.id }) },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `transcript-${student?.studentId || 'student'}-${year.replace('/', '-')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError('Could not download the transcript PDF');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Transcript"
        subtitle={student ? `${student.fullName} (${student.studentId}) · ${student.major}` : undefined}
        actions={(transcript || paramKey) && (
          <div className="toolbar is-flush">
            {transcript && (
              <Button loading={downloading} onClick={downloadPdf} disabled={downloading}>
                {downloading ? 'Preparing…' : 'Download PDF'}
              </Button>
            )}
            {paramKey && (
              <Link className="btn btn-secondary" to={`${ROLE_PATHS[user.role]}/students/${encodeURIComponent(paramKey)}`}>
                Back to student details
              </Link>
            )}
          </div>
        )}
      />

      {!isStudent && !paramKey && (
        <Card>
          <form onSubmit={search}>
            <Field
              label="Student ID or email"
              name="lookup"
              value={lookup}
              onChange={(e) => setLookup(e.target.value)}
            />
            <Button type="submit">Find student</Button>
          </form>
        </Card>
      )}

      {error && <Alert kind="error">{error}</Alert>}
      {loading && (student ? <Alert>Loading transcript…</Alert> : <PageLoader>Loading transcript…</PageLoader>)}

      {years.length > 0 && (
        <Card>
          <Field
            as="select"
            label="Academic year"
            name="academicYear"
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </Field>
        </Card>
      )}

      {transcript?.terms.map((term) => (
        <Card key={term.id} title={term.name}>
          <Table columns={columns} rows={term.courses} empty="No courses for this term." />
        </Card>
      ))}

      {!loading && !error && !student && isStudent && (
        <EmptyState>No transcript available.</EmptyState>
      )}
    </>
  );
}
