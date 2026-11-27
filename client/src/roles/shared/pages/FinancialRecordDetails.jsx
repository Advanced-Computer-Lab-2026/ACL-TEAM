import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Field, Button, Table, Badge, ConfirmDialog, formatDateTime, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../feedback/ToastContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 101 - Coordinator, Administrator (Member 6): one extra-hours financial record with its
// student, request, other payment attempts and history.
// Req 102: refund a paid record to the student's wallet or cancel an unpaid deferred charge,
// directly or by answering the student's reversal request.

const STATUS_TONE = {
  Paid: 'success', Outstanding: 'warning', Pending: 'warning', Failed: 'danger', Refunded: 'neutral', Cancelled: 'neutral',
};
const egp = (n) => (n == null ? '—' : `${Number(n).toLocaleString('en-US')} EGP`);
const when = (d) => (d ? formatDateTime(d) : null);

function Detail({ label, children }) {
  if (children == null || children === '' || children === false) return null;
  return <><dt>{label}</dt><dd>{children}</dd></>;
}

export default function FinancialRecordDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const base = `${ROLE_PATHS[user.role]}/financial-records`;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [confirming, setConfirming] = useState(null); // 'reverse' | 'reject'
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: body } = await api.get(`/financial-records/${id}`);
      setData(body);
      const pending = body.reversalRequests.find((r) => r.status === 'Pending');
      setReason(pending ? pending.reason : '');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the financial record'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const ask = (kind) => {
    if (reason.trim().length < 5) {
      setReasonError('Write a reason of at least 5 characters');
      return;
    }
    setReasonError('');
    setConfirming(kind);
  };

  const act = async () => {
    setBusy(true);
    try {
      const pending = data.reversalRequests.find((r) => r.status === 'Pending');
      const { data: body } = confirming === 'reject'
        ? await api.post(`/financial-records/reversal-requests/${pending._id}/reject`, { reason: reason.trim() })
        : await api.post(`/financial-records/${id}/reverse`, { reason: reason.trim() });
      toast.success(body.message);
      setConfirming(null);
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not update the financial record'));
      setReasonError(err.response?.data?.errors?.reason || '');
      setConfirming(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const back = <Link className="btn btn-secondary" to={base}>Back to financial records</Link>;

  if (loading && !data) return <><PageHeader title="Financial record" actions={back} /><PageLoader>Loading the financial record…</PageLoader></>;
  if (error && !data) return <><PageHeader title="Financial record" actions={back} /><Alert kind="error">{error}</Alert></>;

  const { record, request, related, reversalRequests, reversible } = data;
  const student = record.student;
  const pending = reversalRequests.find((r) => r.status === 'Pending');
  const isRefund = reversible === 'Refund';
  const settlement = record.option === 'Pay now'
    ? ['Pay now', record.method].filter(Boolean).join(' · ')
    : `Deferred to the ${record.installment || 'next installment'}`;
  // Every date the record has, oldest first.
  const timeline = [
    ['Created', record.createdAt], ['Paid', record.paidAt], ['Failed', record.failedAt], ['Deferred', record.deferredAt],
    ['Refunded', record.refundedAt], ['Cancelled', record.cancelledAt],
  ].filter(([, at]) => at).sort((a, b) => new Date(a[1]) - new Date(b[1]));

  const itemColumns = [
    { key: 'code', header: 'Course', render: (i) => <><strong>{i.code}</strong> {i.name}</> },
    { key: 'creditHours', header: 'Hours', align: 'end' },
    { key: 'repeated', header: 'Type', render: (i) => (i.repeated ? 'Repeated' : 'New') },
    { key: 'pricePerHour', header: 'Price / hour', align: 'end', render: (i) => egp(i.pricePerHour) },
    { key: 'subtotal', header: 'Subtotal', align: 'end', render: (i) => egp(i.subtotal) },
  ];
  const relatedColumns = [
    { key: 'reference', header: 'Reference' },
    { key: 'option', header: 'Settlement', render: (r) => (r.option === 'Pay now' ? `Pay now · ${r.method}` : 'Next installment') },
    { key: 'amount', header: 'Amount', align: 'end', render: (r) => egp(r.amount) },
    { key: 'date', header: 'Date', render: (r) => when(r.relevantDate) },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{r.status}</Badge> },
  ];
  const historyColumns = [
    { key: 'at', header: 'Date', render: (h) => when(h.at) },
    { key: 'action', header: 'Action' },
    { key: 'note', header: 'Note', render: (h) => h.note || '—' },
  ];

  const confirmText = confirming === 'reject'
    ? {
      title: `Reject the ${pending?.kind.toLowerCase()} request?`,
      message: `${record.reference} stays ${record.status.toLowerCase()} and ${student?.fullName || 'the student'} is told why.`,
      label: 'Reject request',
    }
    : isRefund
      ? {
        title: `Refund ${egp(record.amount)}?`,
        message: `${egp(record.amount)} goes back to ${student?.fullName || 'the student'}'s wallet and the ${request?.requestedHours ?? ''} extra hours of ${record.requestCode} stop counting. A record can only be refunded once.`,
        label: 'Refund to wallet',
      }
      : {
        title: 'Cancel this deferred charge?',
        message: `${egp(record.amount)} is removed from the ${record.installment || 'next installment'} without crediting the wallet, and the ${request?.requestedHours ?? ''} extra hours of ${record.requestCode} stop counting.`,
        label: 'Cancel the charge',
      };

  return (
    <>
      <PageHeader
        title={`Financial record ${record.reference}`}
        subtitle={`Extra-hours request ${record.requestCode}`}
        actions={back}
      />

      {pending && (
        <Alert kind="warning">
          <strong>{student?.fullName || 'The student'} asked for a {pending.kind.toLowerCase()}</strong> on {when(pending.createdAt)}: “{pending.reason}”
        </Alert>
      )}

      <div className="finrec-grid">
        <Card title="Record">
          <div className="finrec-receipt">
            <div className="finrec-receipt-top">
              <span className="finrec-amount">{egp(record.amount)}</span>
              <Badge tone={STATUS_TONE[record.status] || 'neutral'}>{record.status}</Badge>
            </div>
            <p className="finrec-receipt-meta">{settlement}</p>
          </div>
          <dl className="details-list finrec-facts">
            <Detail label="Gateway reference">{record.gatewayReference}</Detail>
            {timeline.map(([label, at]) => <Detail key={label} label={label}>{when(at)}</Detail>)}
          </dl>
        </Card>

        <Card title="Student">
          {student ? (
            <dl className="details-list finrec-facts">
              <Detail label="Name">{student.fullName}</Detail>
              <Detail label="Student ID">{student.studentId}</Detail>
              <Detail label="Email">{student.email}</Detail>
              <Detail label="Major">{student.major}</Detail>
              <Detail label="Semester">{student.currentSemester}</Detail>
              <Detail label="Wallet balance">{egp(student.walletBalance)}</Detail>
            </dl>
          ) : <p className="text-muted">The student account no longer exists.</p>}
        </Card>
      </div>

      {record.reversal && (
        <Card title={record.reversal.kind === 'Refund' ? 'Refund' : 'Cancellation'}>
          <dl className="details-list finrec-facts">
            <Detail label="Done by">{record.reversal.by ? `${record.reversal.by.fullName} (${record.reversal.by.role})` : null}</Detail>
            <Detail label="On">{when(record.reversal.at)}</Detail>
            <Detail label="Reason">{record.reversal.reason}</Detail>
          </dl>
        </Card>
      )}

      {reversible && (
        <Card title={isRefund ? 'Refund this payment' : 'Cancel this deferred charge'}>
          <p className="field-hint finrec-reverse-hint">
            {isRefund
              ? `Returns ${egp(record.amount)} to the student's wallet.`
              : `Removes ${egp(record.amount)} from the ${record.installment || 'next installment'} without crediting the wallet.`}
            {' '}The related extra hours are revoked, and the extra courses that have no slots yet are removed from the draft schedule.
          </p>
          <Field as="textarea" name="reason" label="Reason" value={reason} rows={3} className="input-lg"
                 onChange={(e) => { setReason(e.target.value); setReasonError(''); }} error={reasonError}
                 hint={pending ? "Pre-filled with the student's reason. Edit it if needed." : 'Kept on the record and shown to the student.'} />
          <div className="toolbar">
            <Button variant={pending ? 'primary' : 'danger'} onClick={() => ask('reverse')} disabled={busy}>
              {pending ? `Approve and ${isRefund ? 'refund' : 'cancel'}` : isRefund ? 'Refund to wallet' : 'Cancel the charge'}
            </Button>
            {pending && <Button variant="danger" onClick={() => ask('reject')} disabled={busy}>Reject the request</Button>}
          </div>
        </Card>
      )}

      {request && (
        <Card title={`Extra-hours request ${request.code}`}>
          <dl className="details-list finrec-facts">
            <Detail label="Term">{request.term}</Detail>
            <Detail label="Requested by">{request.advisor ? `${request.advisor.fullName} (${request.advisor.email})` : null}</Detail>
            <Detail label="Coordinator decision">
              {request.decision?.status}{request.decision?.by ? ` by ${request.decision.by}` : ''}{request.decision?.at ? `, ${when(request.decision.at)}` : ''}
            </Detail>
            <Detail label="Decision note">{request.decision?.note}</Detail>
            <Detail label="Settlement">{[request.settlement?.option, request.settlement?.status].filter(Boolean).join(' · ') || null}</Detail>
            <Detail label="Extra hours">{`${request.requestedHours} hour${request.requestedHours === 1 ? '' : 's'} · ${request.hoursActive ? 'active' : 'not active'}`}</Detail>
          </dl>
          <h3 className="section-title">Courses</h3>
          <Table columns={itemColumns} rows={request.items.map((i) => ({ ...i, id: i.code }))} empty="No courses." />
          <p className="finrec-total"><span>Total</span> <strong>{egp(request.totalCost)}</strong></p>
          {request.history?.length > 0 && (
            <>
              <h3 className="section-title">History</h3>
              <Table columns={historyColumns} rows={[...request.history].reverse().map((h, n) => ({ ...h, id: n }))} />
            </>
          )}
        </Card>
      )}

      {related.length > 0 && (
        <Card title="Other payments for this request">
          <Table columns={relatedColumns} rows={related} onRowClick={(r) => navigate(`${base}/${r._id}`)} />
        </Card>
      )}

      {reversalRequests.some((r) => r.status !== 'Pending') && (
        <Card title="Earlier reversal requests">
          <Table
            columns={[
              { key: 'createdAt', header: 'Asked on', render: (r) => when(r.createdAt) },
              { key: 'kind', header: 'Type' },
              { key: 'reason', header: "Student's reason" },
              { key: 'status', header: 'Answer', render: (r) => <Badge tone={r.status === 'Approved' ? 'success' : 'danger'}>{r.status}</Badge> },
            ]}
            rows={reversalRequests.filter((r) => r.status !== 'Pending')}
          />
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirmText.title}
        message={confirmText.message}
        confirmLabel={confirmText.label}
        confirmVariant={confirming === 'reverse' && pending ? 'primary' : 'danger'}
        busyLabel="Working…"
        busy={busy}
        onConfirm={act}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
