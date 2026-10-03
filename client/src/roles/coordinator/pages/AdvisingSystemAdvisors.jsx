import { useEffect, useState } from 'react';
import { Card, Button, Field, Table, Alert, Badge } from '../../../ui';
import api from '../../../api';
import AssignAdvisorPanel from '../components/AssignAdvisorPanel';

// Req 11, 12 - Coordinator: add or remove advisors from the advising system by GUC email.
// Req 14 - Coordinator: assign a student to an advisor from the advisors table.
// Rendered on the Advisors page (AdvisorManagement.jsx).
const ADVISOR_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;
const ADVISOR_DOMAIN = 'guc.edu.eg';

const DL = { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 };
const DT = { fontWeight: 500 };
const DD = { margin: 0 };

const formatDate = (value) => (value ? new Date(value).toLocaleDateString() : '—');

// Req 13: the change is saved either way; a warning means the advisor's email was not sent.
const resultNotice = (data) => ({ kind: data.emailSent === false ? 'warning' : 'success', text: data.message });

function ConfirmRemove({ advisor, saving, onConfirm, onCancel }) {
  return (
    <Alert kind="warning">
      <p style={{ marginTop: 0 }}>
        Remove {advisor.fullName} from the advising system? Their account and their previous actions
        in the schedule activity history are kept.
      </p>
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <Button variant="danger" onClick={onConfirm} disabled={saving}>
          {saving ? 'Removing…' : 'Yes, remove'}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </Alert>
  );
}

export default function AdvisingSystemAdvisors() {
  const [email, setEmail] = useState('');
  const [found, setFound] = useState(null);
  const [lookupError, setLookupError] = useState('');
  const [looking, setLooking] = useState(false);

  const [advisors, setAdvisors] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const [notice, setNotice] = useState(null); // { kind, text }
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(null); // { advisor, from: 'lookup' | 'list' }
  const [saving, setSaving] = useState(false);
  const [assigning, setAssigning] = useState(null); // Req 14: advisor whose panel is open

  const loadAdvisors = () => {
    setLoadingList(true);
    return api.get('/advisors')
      .then(({ data }) => setAdvisors(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load the advisors'))
      .finally(() => setLoadingList(false));
  };

  useEffect(() => { loadAdvisors(); }, []);

  // Look the advisor up as soon as a complete GUC staff email is typed, so their full name shows.
  const typed = email.trim().toLowerCase();
  const validEmail = ADVISOR_EMAIL.test(typed);
  const domain = typed.includes('@') ? typed.slice(typed.indexOf('@') + 1) : '';
  const wrongDomain = typed.includes('@') && !validEmail && !ADVISOR_DOMAIN.startsWith(domain);

  useEffect(() => {
    setFound(null);
    setLookupError('');
    setLooking(validEmail);
    if (!validEmail) return undefined;

    let cancelled = false;
    const timer = setTimeout(() => {
      api.get(`/advisors/lookup/${encodeURIComponent(typed)}`)
        .then(({ data }) => { if (!cancelled) setFound(data); })
        .catch((err) => {
          if (!cancelled) setLookupError(err.response?.data?.message || 'Could not look up that email');
        })
        .finally(() => { if (!cancelled) setLooking(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [typed, validEmail]);

  const startAction = () => { setNotice(null); setError(''); };

  const addAdvisor = async (e) => {
    e.preventDefault();
    if (!found || found.inAdvisingSystem || !found.isActive) return;
    startAction();
    setSaving(true);
    try {
      const { data } = await api.post('/advisors', { email: found.email });
      setFound(data.advisor);
      setNotice(resultNotice(data));
      await loadAdvisors();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not add the advisor');
    } finally {
      setSaving(false);
    }
  };

  const removeAdvisor = async () => {
    const { advisor } = removing;
    startAction();
    setSaving(true);
    try {
      const { data } = await api.delete(`/advisors/${encodeURIComponent(advisor.email)}`);
      if (found && found.email === advisor.email) setFound(data.advisor);
      if (assigning && assigning.email === advisor.email) setAssigning(null); // Req 14: close its panel
      setNotice(resultNotice(data));
      setRemoving(null);
      await loadAdvisors();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not remove the advisor');
    } finally {
      setSaving(false);
    }
  };

  const askToRemove = (advisor, from) => { startAction(); setRemoving({ advisor, from }); };
  const confirmFor = (from) => removing?.from === from && (
    <ConfirmRemove advisor={removing.advisor} saving={saving}
                   onConfirm={removeAdvisor} onCancel={() => setRemoving(null)} />
  );

  const columns = [
    { key: 'fullName', header: 'Full name' },
    { key: 'email', header: 'GUC email' },
    {
      key: 'isActive', header: 'Account',
      render: (a) => <Badge tone={a.isActive ? 'success' : 'danger'}>{a.isActive ? 'Active' : 'Deactivated'}</Badge>,
    },
    { key: 'addedAt', header: 'Added on', render: (a) => formatDate(a.addedAt) },
    {
      key: 'actions', header: '',
      render: (a) => (
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <Button variant="secondary" onClick={() => { startAction(); setAssigning(a); }}
                  disabled={saving || !a.isActive}>
            Assign student
          </Button>
          <Button variant="secondary" onClick={() => askToRemove(a, 'list')} disabled={saving}>Remove</Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      <Card title="Add or remove an advisor">
        <form onSubmit={addAdvisor}>
          <Field name="advisorEmail" label="Advisor's GUC email" value={email} type="email"
                 placeholder="name@guc.edu.eg" autoComplete="off" style={{ width: '22rem', maxWidth: '100%' }}
                 hint={looking ? 'Looking up advisor…' : "The advisor's full name appears once a valid GUC email is entered."}
                 error={wrongDomain ? 'Advisor emails end in @guc.edu.eg' : ''}
                 onChange={(e) => { setEmail(e.target.value); setRemoving(null); }} />

          {lookupError && <Alert kind="error">{lookupError}</Alert>}

          {found && (
            <>
              <dl style={{ ...DL, marginBottom: 'var(--space-3)' }}>
                <dt style={DT}>Full name</dt><dd style={DD}><strong>{found.fullName}</strong></dd>
                <dt style={DT}>GUC email</dt><dd style={DD}>{found.email}</dd>
                <dt style={DT}>Advising system</dt>
                <dd style={DD}>
                  <Badge tone={found.inAdvisingSystem ? 'success' : 'neutral'}>
                    {found.inAdvisingSystem ? 'In the advising system' : 'Not in the advising system'}
                  </Badge>
                </dd>
                {!found.isActive && (
                  <><dt style={DT}>Account</dt><dd style={DD}><Badge tone="danger">Deactivated</Badge></dd></>
                )}
              </dl>

              {!found.inAdvisingSystem && !found.isActive && (
                <Alert kind="info">This account is deactivated. An Administrator must activate it before it can be added.</Alert>
              )}

              {confirmFor('lookup') || (found.inAdvisingSystem ? (
                <Button variant="danger" onClick={() => askToRemove(found, 'lookup')} disabled={saving}>
                  Remove from advising system
                </Button>
              ) : (
                <Button type="submit" disabled={saving || !found.isActive}>
                  {saving ? 'Adding…' : 'Add to advising system'}
                </Button>
              ))}
            </>
          )}
        </form>
      </Card>

      <Card title="Advisors in the advising system">
        {confirmFor('list')}
        {loadingList
          ? <Alert>Loading advisors…</Alert>
          : <Table columns={columns} rows={advisors} empty="No advisors have been added to the advising system yet." />}
      </Card>

      {assigning && <AssignAdvisorPanel advisor={assigning} onClose={() => setAssigning(null)} />}
    </>
  );
}