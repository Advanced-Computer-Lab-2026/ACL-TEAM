import { useState, useEffect, useCallback } from 'react';
import { PageHeader, DetailCard, Alert, Badge, Button, WorkflowBadge } from '../../../ui';
import api from '../../../api';

// Req 4 - all roles
// Read-only: the server only offers GET /users/profile.

function Row({ label, children }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

export default function Profile() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    api
      .get('/users/profile')
      .then(({ data }) => setProfile(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load profile'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading && !profile) {
    return <><PageHeader title="Profile" /><Alert>Loading profile…</Alert></>;
  }
  if (error) {
    return (
      <>
        <PageHeader title="Profile" />
        <Alert kind="error">{error}</Alert>
        <Button variant="secondary" onClick={load}>Try again</Button>
      </>
    );
  }

  const isStudent =
    profile.role === 'Normal Student' || profile.role === 'Advising Student';

  return (
    <>
      <PageHeader
        title={profile.fullName}
        subtitle={profile.email}
        meta={(
          <>
            <Badge tone="info">{profile.role}</Badge>
            <Badge tone={profile.isActive ? 'success' : 'danger'}>
              {profile.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </>
        )}
      />

      <div className="card-grid">
        <DetailCard title="Account information">
          <dl className="details-list">
            <Row label="Full name">{profile.fullName}</Row>
            <Row label="Email">{profile.email}</Row>
            <Row label="Role"><Badge>{profile.role}</Badge></Row>
            <Row label="Status">
              <Badge tone={profile.isActive ? 'success' : 'danger'}>
                {profile.isActive ? 'Active' : 'Inactive'}
              </Badge>
            </Row>
            <Row label="Member since">{new Date(profile.createdAt).toLocaleDateString()}</Row>
          </dl>
        </DetailCard>

        {isStudent && (
          <DetailCard title="Academic information">
            <dl className="details-list">
              {profile.studentId && <Row label="Student ID">{profile.studentId}</Row>}
              {profile.faculty && <Row label="Faculty">{profile.faculty}</Row>}
              {profile.major && <Row label="Major">{profile.major}</Row>}
              {profile.gpa != null && <Row label="GPA (0.7 best, 5.0 worst)">{profile.gpa.toFixed(1)}</Row>}
              {profile.studyGroup && <Row label="Study group">{profile.studyGroup}</Row>}
              {profile.currentSemester != null && <Row label="Current semester">{profile.currentSemester}</Row>}
              {profile.academicStanding && (
                <Row label="Academic standing">
                  <Badge tone={profile.academicStanding === 'Good Academic Standing' ? 'success' : 'warning'}>
                    {profile.academicStanding}
                  </Badge>
                </Row>
              )}
              {profile.enrollmentStatus && (
                <Row label="Enrollment">
                  <Badge tone={profile.enrollmentStatus === 'active' ? 'success' : 'warning'}>
                    {profile.enrollmentStatus}
                  </Badge>
                </Row>
              )}
            </dl>
          </DetailCard>
        )}

        {isStudent && (profile.advisor || profile.workflowStatus || profile.blockingStep) && (
          <DetailCard title="Advisor and workflow">
            <dl className="details-list">
              {profile.advisor && (
                <Row label="Advisor">{profile.advisor.fullName} ({profile.advisor.email})</Row>
              )}
              {profile.workflowStatus && (
                <Row label="Workflow status"><WorkflowBadge status={profile.workflowStatus} /></Row>
              )}
              {profile.blockingStep && <Row label="Blocking step">{profile.blockingStep}</Row>}
            </dl>
          </DetailCard>
        )}

        {profile.role === 'Advising Student' && profile.walletBalance != null && (
          <DetailCard title="Wallet">
            <dl className="details-list">
              <Row label="Balance">
                <span className="text-emphasis">{profile.walletBalance.toLocaleString()} EGP</span>
              </Row>
            </dl>
          </DetailCard>
        )}
      </div>
    </>
  );
}
