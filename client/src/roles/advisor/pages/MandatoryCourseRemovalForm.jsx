import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Button, Field, PageLoader } from '../../../ui';
import api from '../../../api';

export default function MandatoryCourseRemovalForm() {
  const { studentId } = useParams();
  const [courses, setCourses] = useState([]);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [reasonType, setReasonType] = useState('');
  const [relatedCourseCode, setRelatedCourseCode] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/history/student/${encodeURIComponent(studentId)}/mandatory-courses`)
      .then(({ data }) => {
        if (!active) return;
        setCourses(data.courses || []);
        if ((data.courses || []).length) setSelectedCourse(data.courses[0].code);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || 'Could not load mandatory courses');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [studentId]);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.post('/mandatory-course-removal-requests', {
        studentId,
        courseCode: selectedCourse,
        reasonType,
        relatedCourseCode,
        reason,
      });
      setSuccess('Mandatory-course removal request submitted.');
      setReason('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not submit the request');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Request mandatory-course removal" subtitle="Select an uncompleted mandatory course and submit the reason for removal." actions={<Link className="btn btn-secondary" to={`/advisor/students/${studentId}`}>Back to student</Link>} />
      {loading && <PageLoader>Loading mandatory courses…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}
      {success && <Alert kind="success">{success}</Alert>}
      {!loading && courses.length > 0 && (
        <Card title="Removal request">
          <form onSubmit={submit}>
            <Field as="select" label="Mandatory course" name="courseCode" value={selectedCourse} onChange={(event) => setSelectedCourse(event.target.value)}>
              {courses.map((course) => <option key={course.code} value={course.code}>{course.code} · {course.name} ({course.status})</option>)}
            </Field>
            <p className="field-hint">The coordinator reviews the reason and supporting information before deciding; submitting does not approve or remove the course.</p>
            <Field as="select" label="Removal reason" name="reasonType" value={reasonType} onChange={(event) => setReasonType(event.target.value)}>
              <option value="">Select a reason</option>
              <option value="First makeup eligibility">Incorrect designation: first makeup</option>
              <option value="Second makeup eligibility">Incorrect designation: second makeup</option>
              <option value="Completed more than 157 hours">Deferral: more than 157 completed hours</option>
              <option value="Restricted course pair">Deferral: restricted course pair</option>
            </Field>
            {reasonType === 'Second makeup eligibility' && (
              <p className="field-hint">Explain the failed courses in the term so the coordinator can assess the second-makeup eligibility.</p>
            )}
            {reasonType === 'Completed more than 157 hours' && (
              <p className="field-hint">Include the completed-credit-hour total or supporting details for the coordinator to review.</p>
            )}
            {reasonType === 'Restricted course pair' && (
              <Field label="Related CS, Math, or Physics course code" name="relatedCourseCode" value={relatedCourseCode}
                     onChange={(event) => setRelatedCourseCode(event.target.value)} />
            )}
            <Field as="textarea" label="Reason and supporting information" name="reason" rows="5" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Explain why this course should be removed and include any supporting details." required />
            <div className="toolbar">
              <Button loading={saving} type="submit" disabled={saving || !selectedCourse || !reasonType || !reason.trim()}>{saving ? 'Submitting…' : 'Submit request'}</Button>
            </div>
          </form>
        </Card>
      )}
      {!loading && !courses.length && <Card title="No course to remove"><p className="text-muted mb-0">There are no uncompleted mandatory courses available for a removal request.</p></Card>}
    </>
  );
}
