import { useState, useEffect } from 'react';
import { PageHeader, Card, Alert, Badge } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';

// Req 4 - all roles
export default function Profile() {
  const { user: authUser } = useAuth();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/users/profile')
      .then(({ data }) => setProfile(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load profile'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageHeader title="Profile" subtitle="Loading…" />;
  if (error) return <><PageHeader title="Profile" /><Alert kind="error">{error}</Alert></>;

  const isStudent =
    profile.role === 'Normal Student' || profile.role === 'Advising Student';

  return (
    <>
      <PageHeader title="Profile" subtitle={profile.role} />

      <Card title="Account information">
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 }}>
          <dt style={{ fontWeight: 500 }}>Full name</dt>
          <dd style={{ margin: 0 }}>{profile.fullName}</dd>

          <dt style={{ fontWeight: 500 }}>Email</dt>
          <dd style={{ margin: 0 }}>{profile.email}</dd>

          <dt style={{ fontWeight: 500 }}>Role</dt>
          <dd style={{ margin: 0 }}><Badge>{profile.role}</Badge></dd>

          <dt style={{ fontWeight: 500 }}>Status</dt>
          <dd style={{ margin: 0 }}>
            <Badge tone={profile.isActive ? 'success' : 'danger'}>
              {profile.isActive ? 'Active' : 'Inactive'}
            </Badge>
          </dd>

          <dt style={{ fontWeight: 500 }}>Member since</dt>
          <dd style={{ margin: 0 }}>{new Date(profile.createdAt).toLocaleDateString()}</dd>
        </dl>
      </Card>

      {isStudent && (
        <Card title="Academic information">
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 }}>
            {profile.studentId && (
              <><dt style={{ fontWeight: 500 }}>Student ID</dt><dd style={{ margin: 0 }}>{profile.studentId}</dd></>
            )}
            {profile.faculty && (
              <><dt style={{ fontWeight: 500 }}>Faculty</dt><dd style={{ margin: 0 }}>{profile.faculty}</dd></>
            )}
            {profile.major && (
              <><dt style={{ fontWeight: 500 }}>Major</dt><dd style={{ margin: 0 }}>{profile.major}</dd></>
            )}
            {profile.gpa != null && (
              <><dt style={{ fontWeight: 500 }}>GPA (0.7 best, 5.0 worst)</dt><dd style={{ margin: 0 }}>{profile.gpa}</dd></>
            )}
            {profile.studyGroup && (
              <><dt style={{ fontWeight: 500 }}>Study group</dt><dd style={{ margin: 0 }}>{profile.studyGroup}</dd></>
            )}
            {profile.currentSemester != null && (
              <><dt style={{ fontWeight: 500 }}>Current semester</dt><dd style={{ margin: 0 }}>{profile.currentSemester}</dd></>
            )}
            {profile.academicStanding && (
              <>
                <dt style={{ fontWeight: 500 }}>Academic standing</dt>
                <dd style={{ margin: 0 }}>
                  <Badge tone={profile.academicStanding === 'Good Academic Standing' ? 'success' : 'warning'}>
                    {profile.academicStanding}
                  </Badge>
                </dd>
              </>
            )}
            {profile.enrollmentStatus && (
              <>
                <dt style={{ fontWeight: 500 }}>Enrollment</dt>
                <dd style={{ margin: 0 }}>
                  <Badge tone={profile.enrollmentStatus === 'active' ? 'success' : 'warning'}>
                    {profile.enrollmentStatus}
                  </Badge>
                </dd>
              </>
            )}
            {profile.advisor && (
              <>
                <dt style={{ fontWeight: 500 }}>Advisor</dt>
                <dd style={{ margin: 0 }}>{profile.advisor.fullName} ({profile.advisor.email})</dd>
              </>
            )}
            {profile.workflowStatus && (
              <><dt style={{ fontWeight: 500 }}>Workflow status</dt><dd style={{ margin: 0 }}>{profile.workflowStatus}</dd></>
            )}
            {profile.blockingStep && (
              <><dt style={{ fontWeight: 500 }}>Blocking step</dt><dd style={{ margin: 0 }}>{profile.blockingStep}</dd></>
            )}
          </dl>
        </Card>
      )}

      {profile.role === 'Advising Student' && profile.walletBalance != null && (
        <Card title="Wallet">
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 }}>
            <dt style={{ fontWeight: 500 }}>Balance</dt>
            <dd style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600 }}>
              {profile.walletBalance.toLocaleString()} EGP
            </dd>
          </dl>
        </Card>
      )}
    </>
  );
}
