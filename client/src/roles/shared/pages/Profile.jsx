import { useState, useEffect, useCallback } from 'react';
import { PageHeader, Alert, Badge, Button, WorkflowBadge, PageLoader } from '../../../ui';
import api from '../../../api';
import ProfileCard from '../components/ProfileCard';

// Req 4 - students (staff see their profile in the header popup, layouts/ProfileMenu.jsx)
// Read-only: the server only offers GET /users/profile.
// Laid out like the home page's profile card: a teal band (name, role, status) over the account rows,
// with one card beside it for the academic, advisor and wallet sections.

function Row({ label, children }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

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
    return <><PageHeader title="Profile" /><PageLoader>Loading profile…</PageLoader></>;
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
  const hasWorkflow = isStudent && (profile.advisor || profile.workflowStatus || profile.blockingStep);
  const hasWallet = profile.role === 'Advising Student' && profile.walletBalance != null;

  return (
    <div className={`profile-page${isStudent ? ' has-studies' : ''}`}>
      <section className="card profile-card">
        <ProfileCard profile={profile} title="Account information" />
      </section>

      {isStudent && (
        <section className="card profile-studies">
          <div className="card-section">
            <h2>Academic information</h2>
            <dl className="details-list">
              {profile.studentId && <Row label="Student ID">{profile.studentId}</Row>}
              {profile.faculty && <Row label="Faculty">{profile.faculty}</Row>}
              {profile.major && <Row label="Major">{profile.major}</Row>}
              {profile.gpa != null && (
                <Row label="GPA">
                  {profile.gpa.toFixed(1)}
                  <span className="profile-note">0.7 best · 5.0 worst</span>
                </Row>
              )}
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
                    {capitalize(profile.enrollmentStatus)}
                  </Badge>
                </Row>
              )}
            </dl>
          </div>

          {hasWorkflow && (
            <div className="card-section">
              <h2>Advisor and workflow</h2>
              <dl className="details-list">
                {profile.advisor && (
                  <Row label="Advisor">
                    {profile.advisor.fullName}
                    <span className="profile-note">{profile.advisor.email}</span>
                  </Row>
                )}
                {profile.workflowStatus && (
                  <Row label="Workflow status"><WorkflowBadge status={profile.workflowStatus} /></Row>
                )}
                {profile.blockingStep && <Row label="Blocking step">{profile.blockingStep}</Row>}
              </dl>
            </div>
          )}

          {hasWallet && (
            <div className="card-section">
              <h2>Wallet</h2>
              <dl className="details-list">
                <Row label="Balance">{profile.walletBalance.toLocaleString()} EGP</Row>
              </dl>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
