import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Card, Button, Field, Alert, Badge, EmptyState, ConfirmDialog, SheetSection, Fact } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

// Req 10 - Administrator (Member 6): activate or deactivate any account, students and staff alike.
// Two ways in:
//   /administrator/accounts                     - the Accounts menu item: search for an account.
//   /administrator/students/:studentId/account  - one account, opened from the Accounts lookup.
// :studentId may be the database id, the student ID (64-20001) or the GUC email.
const NO_SELECTION = 'find'; // /administrator/students/find/account opens the lookup only

export default function AccountStatus() {
  const { studentId } = useParams();
  const navigate = useNavigate();
  const { state } = useLocation();
  const { user: me } = useAuth();

  const [account, setAccount] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lookup, setLookup] = useState('');

  const selected = studentId && studentId !== NO_SELECTION;
  // The search only shows when the Administrator is looking an account up, not when they
  // arrived from a student's page with the account already chosen.
  const searching = !selected || Boolean(state?.fromLookup);

  useEffect(() => {
    setAccount(null);
    setError('');
    setConfirming(false);
    if (!selected) return;

    setLoading(true);
    api.get(`/users/${encodeURIComponent(studentId)}/account`)
      .then(({ data }) => setAccount(data))
      .catch((err) => setError(getErrorMessage(err, 'Could not load the account')))
      .finally(() => setLoading(false));
  }, [studentId, selected]);

  const findAccount = (e) => {
    e.preventDefault();
    const key = lookup.trim();
    if (key) navigate(`/administrator/students/${encodeURIComponent(key)}/account`, { state: { fromLookup: true } });
  };

  const changeStatus = async () => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/users/${account.id}/status`, { isActive: !account.isActive });
      setAccount(data.account);
      toast.success(data.message);
      setConfirming(false);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not update the account status'));
    } finally {
      setSaving(false);
    }
  };

  const isMe = account && me && String(account.id) === String(me.id);
  const isStudent = Boolean(account?.studentId);
  const back = searching
    ? <Link className="btn btn-secondary" to="/administrator/students">Back to students</Link>
    : <Link className="btn btn-secondary" to={`/administrator/students/${encodeURIComponent(studentId)}`}>Back to student details</Link>;

  return (
    <>
      <PageHeader
        title="Account status"
        subtitle={account
          ? `${account.fullName} · ${account.email}`
          : "Activate or deactivate a user account. Deactivation blocks login but keeps all of the user's history."}
        actions={back}
      />

      {searching && (
        <Card title="Find an account">
          {/* The hint sits under the row so the Find button lines up with the input. */}
          <form onSubmit={findAccount} className="toolbar is-flush">
            <Field name="lookup" label="GUC email or student ID" aria-describedby="lookup-hint" value={lookup}
                   placeholder="name@student.guc.edu.eg or 64-20001" className="input-md"
                   onChange={(e) => setLookup(e.target.value)} />
            <Button type="submit" disabled={!lookup.trim()}>Find</Button>
          </form>
          <p className="field-hint mb-0" id="lookup-hint">Staff accounts are found by their GUC email.</p>
        </Card>
      )}

      {!selected && <EmptyState>Search for an account above to see and change its status.</EmptyState>}
      {loading && <Alert>Loading account…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {account && (
        <div className="card detail-sheet">
          <SheetSection title="Account">
            <dl className="fact-grid">
              {/* The name and GUC email are in the page header, so they are not repeated here. */}
              <Fact label="Role"><Badge>{account.role}</Badge></Fact>
              {isStudent && <Fact label="Student ID">{account.studentId}</Fact>}
              {account.major && <Fact label="Major">{account.major}</Fact>}
              {account.currentSemester != null && <Fact label="Current semester">{account.currentSemester}</Fact>}
            </dl>
          </SheetSection>

          <SheetSection title="Access">
            <div className="badge-row">
              <Badge tone={account.isActive ? 'success' : 'danger'}>{account.isActive ? 'Active' : 'Deactivated'}</Badge>
            </div>
            <p className="text-muted">
              {account.isActive
                ? `${account.fullName} can log in. Deactivating blocks login but keeps their academic, scheduling and audit history.`
                : `${account.fullName} cannot log in. Their academic, scheduling and audit history is kept.`}
            </p>
            {isMe ? (
              <Alert kind="info">This is your own account. You cannot deactivate it.</Alert>
            ) : account.isActive ? (
              <Button variant="danger" onClick={() => setConfirming(true)}>Deactivate account</Button>
            ) : (
              <Button loading={saving} onClick={changeStatus} disabled={saving}>{saving ? 'Saving…' : 'Activate account'}</Button>
            )}
          </SheetSection>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        title={`Deactivate ${account?.fullName}'s account?`}
        message="They will no longer be able to log in. Their academic, scheduling and audit history is kept, and you can activate the account again at any time."
        confirmLabel="Yes, deactivate"
        busyLabel="Saving…"
        busy={saving}
        onConfirm={changeStatus}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
