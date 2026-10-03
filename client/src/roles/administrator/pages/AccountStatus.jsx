import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Card, Button, Field, Alert, Badge, EmptyState } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';
import api from '../../../api';

// Req 10 - Administrator (Member 6)
// Reached from the student details page: /administrator/students/:studentId/account
// :studentId may be the database id, the student ID (64-20001) or the GUC email.
const NO_SELECTION = 'find'; // /administrator/students/find/account opens the lookup only

const DL = { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 };
const DT = { fontWeight: 500 };
const DD = { margin: 0 };

export default function AccountStatus() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { user: me } = useAuth();

  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookup, setLookup] = useState('');

  const selected = studentId && studentId !== NO_SELECTION;

  useEffect(() => {
    setAccount(null);
    setError('');
    setNotice('');
    setConfirming(false);
    if (!selected) return;

    setLoading(true);
    api.get(`/users/${encodeURIComponent(studentId)}/account`)
      .then(({ data }) => setAccount(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load the account'))
      .finally(() => setLoading(false));
  }, [studentId, selected]);

  const findAccount = (e) => {
    e.preventDefault();
    const key = lookup.trim();
    if (key) navigate(`/administrator/students/${encodeURIComponent(key)}/account`);
  };

  const changeStatus = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.patch(`/users/${account.id}/status`, { isActive: !account.isActive });
      setAccount(data.account);
      setNotice(data.message);
      setConfirming(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not update the account status');
    } finally {
      setSaving(false);
    }
  };

  const isMe = account && me && String(account.id) === String(me.id);
  const deactivating = account?.isActive;

  return (
    <>
      <PageHeader
        title="Account status"
        subtitle="Activate or deactivate a user account. Deactivation blocks login but keeps all of the user's history."
        actions={
          <Link className="btn btn-secondary" style={{ textDecoration: 'none' }} to="/administrator/students">
            Back to students
          </Link>
        }
      />

      {/* Lookup: works for any user (students and staff) and is the way in until the
          student details page links here. Safe to keep or remove once it does. */}
      <Card title="Find an account">
        <form onSubmit={findAccount} className="toolbar">
          <Field name="lookup" label="GUC email or student ID" value={lookup}
                 placeholder="name@student.guc.edu.eg or 64-20001" style={{ width: '22rem', maxWidth: '100%' }}
                 onChange={(e) => setLookup(e.target.value)} />
          <Button type="submit" disabled={!lookup.trim()}>Find</Button>
        </form>
      </Card>

      {notice && <Alert kind="success">{notice}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {!selected && <EmptyState>Search for an account above to see and change its status.</EmptyState>}
      {loading && <Alert>Loading account…</Alert>}

      {account && (
        <Card title={account.fullName}>
          <dl style={DL}>
            <dt style={DT}>GUC email</dt><dd style={DD}>{account.email}</dd>
            <dt style={DT}>Role</dt><dd style={DD}><Badge>{account.role}</Badge></dd>
            {account.studentId && <><dt style={DT}>Student ID</dt><dd style={DD}>{account.studentId}</dd></>}
            {account.major && <><dt style={DT}>Major</dt><dd style={DD}>{account.major}</dd></>}
            {account.currentSemester != null && (
              <><dt style={DT}>Current semester</dt><dd style={DD}>{account.currentSemester}</dd></>
            )}
            <dt style={DT}>Account status</dt>
            <dd style={DD}>
              <Badge tone={account.isActive ? 'success' : 'danger'}>
                {account.isActive ? 'Active' : 'Deactivated'}
              </Badge>
            </dd>
          </dl>

          <div style={{ marginTop: 'var(--space-4)' }}>
            {isMe ? (
              <Alert kind="info">This is your own account. You cannot deactivate it.</Alert>
            ) : confirming ? (
              <Alert kind="warning">
                <p style={{ marginTop: 0 }}>
                  {deactivating
                    ? `${account.fullName} will no longer be able to log in. Their academic, scheduling and audit history is kept.`
                    : `${account.fullName} will be able to log in again.`}
                </p>
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <Button variant={deactivating ? 'danger' : 'primary'} onClick={changeStatus} disabled={saving}>
                    {saving ? 'Saving…' : deactivating ? 'Yes, deactivate' : 'Yes, activate'}
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirming(false)} disabled={saving}>Cancel</Button>
                </div>
              </Alert>
            ) : (
              <Button variant={deactivating ? 'danger' : 'primary'} onClick={() => { setNotice(''); setConfirming(true); }}>
                {deactivating ? 'Deactivate account' : 'Activate account'}
              </Button>
            )}
          </div>
        </Card>
      )}
    </>
  );
}
