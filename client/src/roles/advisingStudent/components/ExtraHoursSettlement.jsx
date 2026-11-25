import { useState } from 'react';
import { Card, Button, Alert, Badge, Table, Field, ConfirmDialog } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { formatPaymentDateTime } from '../../shared/components/ExtraHoursRequestCards';
import {
  RECORD_TONE, egp, hoursText, settlementText, recordStatusText,
} from '../../shared/extraHoursFormat';

// Reqs 90-94, 97, 102 - Advising Student: settle an approved extra-hours request, then view
// or download the proof of settlement. Nothing is paid or activated until the student confirms
// one option. The sandbox gateway only reports an outcome: card details are never entered here
// and are never sent to the server.

const downloadHtml = async (path, fallbackName) => {
  const res = await api.get(path, { params: { format: 'html' }, responseType: 'blob' });
  const header = res.headers['content-disposition'] || '';
  const name = /filename="([^"]+)"/.exec(header)?.[1] || fallbackName;
  const url = URL.createObjectURL(res.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

export function SettlementCard({ request, settlement, onChanged }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(null); // 'wallet' | 'installment'
  const [busy, setBusy] = useState(false);
  const [checkout, setCheckout] = useState(null);
  const [error, setError] = useState('');

  if (request.decision.status !== 'Approved' || !settlement) return null;
  const base = `/extra-hours-requests/${encodeURIComponent(request._id)}`;

  const run = async (action, success) => {
    setBusy(true);
    setError('');
    try {
      const res = await withToast(toast, action, { success: (r) => success?.(r) ?? r.data.message, error: 'Could not complete this step' });
      await onChanged();
      return res;
    } catch (err) {
      setError(getErrorMessage(err));
      await onChanged();
      return null;
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    const kind = confirming;
    setConfirming(null);
    await run(() => api.post(`${base}/settle/${kind}`, { confirm: true }));
  };

  const startGateway = async () => {
    const res = await run(() => api.post(`${base}/settle/gateway`, {}), () => 'Sandbox checkout opened');
    if (res) setCheckout(res.data.checkout);
  };

  const finishGateway = async (outcome) => {
    const res = await run(
      () => api.post(`${base}/settle/gateway/complete`, { recordId: checkout.recordId, outcome }),
      (r) => r.data.message
    );
    if (res) setCheckout(null);
  };

  const activeCheckout = checkout || (settlement.openCheckout
    ? { recordId: settlement.openCheckout, amount: request.totalCost, provider: 'Sandbox payment gateway' }
    : null);

  if (!settlement.canSettle) {
    return (
      <Card title="Payment">
        <p className="mt-0 mb-0">
          {request.settlement.status === 'Paid' && 'This request is paid and the extra hours are active.'}
          {request.settlement.status === 'Deferred to Next Installment' && 'This request was added to your next university installment and the extra hours are active.'}
          {!['Paid', 'Deferred to Next Installment'].includes(request.settlement.status) && 'This request cannot be paid right now.'}
        </p>
      </Card>
    );
  }

  return (
    <Card title="Choose how to pay">
      <p className="mt-0">
        The Coordinator approved this request. The extra hours and courses are <strong>not active</strong> until you
        confirm one of the options below. Total to pay: <strong>{egp(request.totalCost)}</strong>.
      </p>
      {settlement.retryAvailable && (
        <Alert kind="warning">
          Your last gateway payment {request.settlement.status === 'Failed' ? 'failed' : 'was cancelled'}. Nothing was charged.
          You can retry the gateway or choose another option.
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      <h3 className="section-title">Pay now</h3>
      <div className="toolbar">
        <Button onClick={() => setConfirming('wallet')} disabled={busy || !settlement.walletSufficient}>
          Pay with wallet ({egp(settlement.walletBalance)})
        </Button>
        <Button variant="secondary" onClick={startGateway} disabled={busy}>
          {settlement.retryAvailable ? 'Retry with payment gateway (sandbox)' : 'Pay with payment gateway (sandbox)'}
        </Button>
      </div>
      {!settlement.walletSufficient && (
        <p className="text-muted text-small mt-0">
          Your wallet balance is below {egp(request.totalCost)}, so the wallet cannot be used. Split payments are not available.
        </p>
      )}

      {activeCheckout && (
        <div className="mt-3">
          <h3 className="section-title">Sandbox payment gateway</h3>
          <p className="mt-0">
            Test checkout for <strong>{egp(activeCheckout.amount)}</strong>. Card details are entered only on a real gateway page;
            this sandbox never asks for or stores them. Choose the result to simulate.
          </p>
          <div className="toolbar is-flush">
            <Button onClick={() => finishGateway('success')} disabled={busy || !checkout}>Simulate successful payment</Button>
            <Button variant="danger" onClick={() => finishGateway('failure')} disabled={busy || !checkout}>Simulate failed payment</Button>
            <Button variant="secondary" onClick={() => finishGateway('cancel')} disabled={busy || !checkout}>Cancel payment</Button>
          </div>
          {!checkout && (
            <p className="text-muted text-small mb-0 mt-2">
              A checkout was left open. Select the gateway button above to resume it.
            </p>
          )}
        </div>
      )}

      <h3 className="section-title">Pay later</h3>
      <div className="toolbar is-flush">
        <Button variant="secondary" onClick={() => setConfirming('installment')} disabled={busy}>
          Add to next university installment
        </Button>
      </div>
      <p className="text-muted text-small mb-0">
        The amount is added to your {settlement.nextInstallment}. It is not charged to your wallet or the gateway.
      </p>

      <ConfirmDialog
        open={Boolean(confirming)}
        title={confirming === 'wallet' ? 'Pay from your wallet?' : 'Add to your next installment?'}
        message={confirming === 'wallet'
          ? `${egp(request.totalCost)} will be deducted from your wallet now and the extra hours will become active.`
          : `${egp(request.totalCost)} will be added to your ${settlement.nextInstallment} and the extra hours will become active now.`}
        confirmLabel={confirming === 'wallet' ? 'Pay now' : 'Add to installment'}
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setConfirming(null)}
      />
    </Card>
  );
}

export function ReceiptCard({ requestId, receipt, onClose }) {
  const toast = useToast();
  if (!receipt) return null;
  const paid = receipt.kind === 'paid_receipt';
  const download = () => withToast(toast,
    () => downloadHtml(`/extra-hours-requests/${encodeURIComponent(requestId)}/receipt?record=${encodeURIComponent(receipt.recordId)}`, `${receipt.reference}.html`),
    { error: 'Could not download the document' }).catch(() => {});
  return (
    <Card title={paid ? 'Paid Receipt' : 'Deferred-Payment Confirmation'}>
      {!paid && <Alert kind="warning">{receipt.notice}</Alert>}
      <dl className="details-list">
        <dt>Student</dt>
        <dd>{receipt.student.fullName}<br /><span className="text-muted">{receipt.student.studentId} · {receipt.student.email}</span></dd>
        <dt>Request</dt>
        <dd>{receipt.requestCode}{receipt.term ? ` · ${receipt.term}` : ''}</dd>
        {paid ? (
          <>
            <dt>Amount paid</dt><dd>{egp(receipt.amountPaid)}</dd>
            <dt>Payment date</dt><dd>{formatPaymentDateTime(receipt.paidAt)}</dd>
            <dt>Payment method</dt><dd>{receipt.paymentMethod}</dd>
            <dt>Transaction reference</dt><dd>{receipt.transactionReference}</dd>
          </>
        ) : (
          <>
            <dt>Related installment</dt><dd>{receipt.relatedInstallment}</dd>
            <dt>Amount due</dt><dd>{egp(receipt.amountDue)}</dd>
            <dt>Confirmation date</dt><dd>{formatPaymentDateTime(receipt.confirmedAt)}</dd>
            <dt>Deferred-charge reference</dt><dd>{receipt.reference}</dd>
          </>
        )}
      </dl>
      <Table
        columns={[
          { key: 'code', header: 'Course' },
          { key: 'name', header: 'Name' },
          { key: 'creditHours', header: 'Hours', render: (i) => hoursText(i.creditHours) },
          { key: 'pricePerHour', header: 'Price per hour', render: (i) => egp(i.pricePerHour) },
          { key: 'subtotal', header: 'Subtotal', render: (i) => egp(i.subtotal) },
        ]}
        rows={receipt.items.map((item) => ({ ...item, id: item.code }))}
      />
      <div className="toolbar is-flush mt-3">
        <Button onClick={download}>Download {paid ? 'receipt' : 'confirmation'}</Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    </Card>
  );
}

// Payment attempts and deferred charges of this request, with receipt, retry and reversal actions
export function StudentRecordsCard({ requestId, records, settlement, onChanged }) {
  const toast = useToast();
  const [receipt, setReceipt] = useState(null);
  const [reversal, setReversal] = useState(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [busy, setBusy] = useState(false);

  const openReceipt = async (record) => {
    try {
      const res = await api.get(`/extra-hours-requests/${encodeURIComponent(requestId)}/receipt`, { params: { record: record._id } });
      setReceipt({ ...res.data.receipt, recordId: record._id });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not load the document'));
    }
  };

  const sendReversal = async () => {
    setBusy(true);
    setReasonError('');
    try {
      await withToast(toast,
        () => api.post(`/extra-hours-requests/records/${encodeURIComponent(reversal._id)}/reversal-request`, { reason }),
        { success: (r) => r.data.message, error: 'Could not send the request' });
      setReversal(null);
      setReason('');
      await onChanged();
    } catch (err) {
      setReasonError(err.response?.data?.errors?.reason || getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'date', header: 'Date', render: (r) => <span className="text-nowrap">{formatPaymentDateTime(r.relevantDate)}</span> },
    {
      key: 'option', header: 'Settlement',
      render: (r) => <>{settlementText(r)}{r.installment && <><br /><span className="text-muted text-small">{r.installment}</span></>}</>,
    },
    { key: 'amount', header: 'Amount', render: (r) => <span className="text-nowrap">{egp(r.amount)}</span> },
    { key: 'reference', header: 'Reference', render: (r) => <span className="text-small text-nowrap">{r.reference}</span> },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={RECORD_TONE[r.status] || 'neutral'}>{recordStatusText(r)}</Badge> },
    {
      key: 'actions', header: 'Actions',
      render: (r) => (
        <div className="toolbar is-flush">
          {r.status === 'Paid' && <Button variant="secondary" onClick={() => openReceipt(r)}>View receipt</Button>}
          {r.status === 'Outstanding' && <Button variant="secondary" onClick={() => openReceipt(r)}>View confirmation</Button>}
          {['Paid', 'Outstanding'].includes(r.status) && (
            <Button variant="secondary" onClick={() => { setReversal(r); setReason(''); setReasonError(''); }}>
              {r.status === 'Paid' ? 'Request refund' : 'Request cancellation'}
            </Button>
          )}
          {['Failed', 'Cancelled'].includes(r.status) && r.method === 'Gateway' && settlement?.canSettle && (
            <span className="text-muted text-small">Retry above</span>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <Card title="Payments and deferred charges">
        <Table columns={columns} rows={records} empty="No payment or deferred charge has been made for this request yet." />
      </Card>
      {reversal && (
        <Card title={reversal.status === 'Paid' ? 'Request a refund' : 'Request a cancellation'}>
          <Field as="textarea" name="reversal-reason" label={`Why do you need this for ${reversal.reference}?`}
                 rows={3} maxLength={1000} value={reason} error={reasonError}
                 onChange={(e) => setReason(e.target.value)} />
          <div className="toolbar is-flush">
            <Button onClick={sendReversal} disabled={busy}>Send to Coordinator</Button>
            <Button variant="secondary" onClick={() => setReversal(null)} disabled={busy}>Cancel</Button>
          </div>
        </Card>
      )}
      <ReceiptCard requestId={requestId} receipt={receipt} onClose={() => setReceipt(null)} />
    </>
  );
}
