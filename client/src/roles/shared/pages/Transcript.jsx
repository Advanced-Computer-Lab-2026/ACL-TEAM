import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PageHeader, Card, Field, Button, Table, Alert, EmptyState } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';

// Req 55, 56 - Advising Student, Advisor, Coordinator

const errMsg = (err, fallback) => err.response?.data?.message || fallback;
const dash = (v) => v ?? '—';

const columns = [
  { key: 'code', header: 'Code' },
  { key: 'name', header: 'Course' },
  { key: 'creditHours', header: 'Credit hours' },
  { key: 'grade', header: 'Grade' },
  { key: 'firstMakeupGrade', header: 'First makeup', render: (r) => dash(r.firstMakeupGrade) },
  { key: 'secondMakeupGrade', header: 'Second makeup', render: (r) => dash(r.secondMakeupGrade) },
];

export default function Transcript() {
  const { user } = useAuth();
  const { studentId: paramKey } = useParams(); // advisor / coordinator route
  const isStudent = user.role === 'Advising Student';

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
        else setError('This student has no results yet.');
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

  // Req 56: download the displayed transcript as a PDF.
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
      // With responseType 'blob' the server's JSON error arrives as a Blob, so read it as text.
      let message = 'Could not download the transcript PDF';
      try {
        const body = JSON.parse(await err.response.data.text());
        if (body.message) message = body.message;
      } catch {
        /* keep the generic message */
      }
      setError(message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Transcript"
        subtitle={student ? `${student.fullName} (${student.studentId}) · ${student.major}` : undefined}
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
      {loading && <p>Loading…</p>}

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
          <Button onClick={downloadPdf} disabled={!year || downloading}>
            {downloading ? 'Preparing…' : 'Download PDF'}
          </Button>
        </Card>
      )}

      {transcript?.terms.map((term) => (
        <Card key={term.id} title={term.name}>
          <Table columns={columns} rows={term.courses} empty="No results for this term." />
        </Card>
      ))}

      {!loading && !error && !student && isStudent && (
        <EmptyState>No transcript available.</EmptyState>
      )}
    </>
  );
}