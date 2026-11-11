import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Button, Field } from '../../../ui';
import api from '../../../api';

export default function MandatoryCourseRemovalRequestDetails() {
  const { id } = useParams();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState('Approved');
  const [responseNote, setResponseNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/mandatory-course-removal-requests/${id}`)
      .then(({ data }) => {
        if (!active) return;
        setRequest(data);
        setDecision(data.status === 'Rejected' ? 'Rejected' : 'Approved');
        setResponseNote(data.responseNote || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || 'Could not load the request');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [id]);

  const submitDecision = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.patch(`/mandatory-course-removal-requests/${id}`, { status: decision, responseNote });
      // The reply is the bare request (ids, not names), so keep the loaded student/advisor/course.
      const { status, responseNote: note, reviewedAt } = data.request;
      setRequest((current) => ({ ...current, status, responseNote: note, reviewedAt }));
      setSaved(data.message);
      setError('');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save the decision');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Mandatory-course removal request" subtitle={request ? `Request #${request._id.slice(-6)}` : undefined} actions={<Link className="btn btn-secondary" to="/coordinator/mandatory-course-removal-requests">Back to list</Link>} />
      {loading && <Alert>Loading request…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {saved && <Alert kind="success">{saved}</Alert>}
      {request && (
        <>
          <Card title="Request details">
            <dl className="details-list">
              <dt>Student</dt><dd>{request.student?.fullName} ({request.student?.studentId})</dd>
              <dt>Advisor</dt><dd>{request.advisor?.fullName} ({request.advisor?.email})</dd>
              <dt>Course</dt><dd>{request.course ? `${request.course.code} · ${request.course.name}` : request.courseCode}</dd>
              <dt>Reason category</dt><dd>{request.reasonType}</dd>
              {request.relatedCourseCode && <><dt>Related course</dt><dd>{request.relatedCourseCode}</dd></>}
              <dt>Reason</dt><dd>{request.reason}</dd>
              <dt>Status</dt><dd>{request.status}</dd>
              <dt>Submitted</dt><dd>{new Date(request.submittedAt).toLocaleString()}</dd>
            </dl>
          </Card>
          {request.status !== 'Pending' ? (
            <Card title="Decision">
              <dl className="details-list">
                <dt>Decision</dt><dd>{request.status}</dd>
                <dt>Response note</dt><dd>{request.responseNote || '—'}</dd>
                {request.reviewedAt && <><dt>Decided</dt><dd>{new Date(request.reviewedAt).toLocaleString()}</dd></>}
              </dl>
            </Card>
          ) : (
          <Card title="Decision">
            <form onSubmit={submitDecision}>
              <Field as="select" label="Decision" name="decision" value={decision} onChange={(event) => setDecision(event.target.value)}>
                <option value="Approved">Approve</option>
                <option value="Rejected">Reject</option>
              </Field>
              <Field as="textarea" label="Response note" name="responseNote" rows="4" value={responseNote} onChange={(event) => setResponseNote(event.target.value)} placeholder="Add a response note for the advisor and the student." />
              <div className="toolbar">
                <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save decision'}</Button>
              </div>
            </form>
          </Card>
          )}
        </>
      )}
    </>
  );
}
