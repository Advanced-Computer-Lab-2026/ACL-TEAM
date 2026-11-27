import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Card, Table, Alert, Badge, Button, Field, formatDate } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { SHOW_TEST_TOOLS } from '../../../devFlags';

// Wallet top-ups are paid by card on Stripe's own checkout page (test mode), so card details are
// never entered here and never sent to our server. Stripe sends the student back with
// ?checkout=success|cancel&ref=<top-up id>, and the server asks Stripe what happened.
const TOP_UP_MIN = 100;
const TOP_UP_MAX = 50000;
const QUICK_AMOUNTS = [500, 1000, 2000];
const TYPE_LABEL = { deferred_charge: 'deferred charge', top_up: 'top-up' };
const TYPE_TONE = { refund: 'success', top_up: 'success', deferred_charge: 'info' };
const STATUS_TONE = { Pending: 'warning', Failed: 'danger', Cancelled: 'neutral' };
const RESULT_TOAST = { Completed: 'success', Failed: 'error', Cancelled: 'info', Pending: 'warning' };
const isCredit = (r) => r.type === 'refund' || (r.type === 'top_up' && r.status === 'Completed');

// Req 89 - Advising Student
export default function Wallet() {
  const [balance, setBalance] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const toast = useToast();
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpError, setTopUpError] = useState('');
  const [gatewayAvailable, setGatewayAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const handledReturn = useRef(false);

  const fetchData = useCallback(async (p) => {
    setLoading(true);
    setError('');
    try {
      const [balRes, txRes] = await Promise.all([
        api.get('/wallet'),
        api.get('/wallet/transactions', { params: { page: p, limit: 15 } }),
      ]);
      setBalance(balRes.data.balance);
      setGatewayAvailable(Boolean(balRes.data.gatewayAvailable));
      setTransactions(txRes.data.transactions);
      setPage(txRes.data.page);
      setTotalPages(txRes.data.totalPages);
    } catch (err) {
      if (err.response?.status === 403) {
        setError('You do not have access to the wallet.');
      } else {
        setError(err.response?.data?.message || 'Could not load wallet data');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(1); }, [fetchData]);

  // Back from Stripe: record the result once, then drop it from the address so a reload does not repeat it
  useEffect(() => {
    const result = searchParams.get('checkout');
    const ref = searchParams.get('ref');
    if (!result || !ref || handledReturn.current) return;
    handledReturn.current = true;
    setSearchParams({}, { replace: true });
    (async () => {
      setBusy(true);
      try {
        const { data } = await api.post('/wallet/top-up/gateway/complete', { transactionId: ref, cancel: result === 'cancel' });
        toast[RESULT_TOAST[data.status] || 'info'](data.message);
      } catch (err) {
        toast.error(getErrorMessage(err, 'Could not check the payment with Stripe'));
      } finally {
        setBusy(false);
        fetchData(1);
      }
    })();
  }, [searchParams, setSearchParams, toast, fetchData]);

  const handleSettlement = async (eventType, amount, reference) => {
    setActionMessage('');
    setActionError('');
    try {
      const { data } = await api.post('/wallet/transactions', { eventType, amount, reference });
      setActionMessage(data.message);
      await fetchData(1);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not process transaction');
    }
  };

  const startTopUp = async (event) => {
    event.preventDefault();
    const amount = Number(topUpAmount);
    if (!Number.isInteger(amount) || amount < TOP_UP_MIN || amount > TOP_UP_MAX) {
      setTopUpError(`Enter a whole amount from ${TOP_UP_MIN.toLocaleString()} to ${TOP_UP_MAX.toLocaleString()} EGP`);
      return;
    }
    setTopUpError('');
    setBusy(true);
    try {
      const { data } = await withToast(toast, () => api.post('/wallet/top-up/gateway', { amount }),
        { error: 'Could not open the payment gateway' });
      window.location.assign(data.checkout.url); // Stripe's hosted checkout page
    } catch {
      // withToast already showed the error; the amount stays for a retry.
      setBusy(false);
    }
  };

  if (loading && balance === null) return <><PageHeader title="Wallet" /><Alert>Loading wallet…</Alert></>;
  if (error) return <><PageHeader title="Wallet" /><Alert kind="error">{error}</Alert></>;

  const columns = [
    {
      key: 'createdAt',
      header: 'Date',
      render: (r) => formatDate(r.createdAt),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => (
        <>
          <Badge tone={TYPE_TONE[r.type] || 'warning'}>{TYPE_LABEL[r.type] || r.type}</Badge>
          {r.status && r.status !== 'Completed' && <> <Badge tone={STATUS_TONE[r.status]}>{r.status.toLowerCase()}</Badge></>}
        </>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (r) => (
        <span className={isCredit(r) ? 'amount-credit' : r.type === 'top_up' ? 'text-muted' : 'amount-debit'}>
          {isCredit(r) ? '+' : r.type === 'deferred_charge' || r.type === 'top_up' ? '' : '−'}{r.amount.toLocaleString()} EGP
        </span>
      ),
    },
    {
      key: 'balanceAfter',
      header: 'Balance after',
      render: (r) => `${r.balanceAfter.toLocaleString()} EGP`,
    },
    {
      key: 'reference',
      header: 'Reference',
      render: (r) => r.reference || '—',
    },
  ];

  return (
    <>
      <PageHeader title="Wallet" subtitle="View your balance and transaction history" />

      {actionError && <Alert kind="error">{actionError}</Alert>}
      {actionMessage && <Alert kind="success">{actionMessage}</Alert>}

      <Card title="Current balance">
        <p className="stat-value is-primary">
          {balance != null ? `${balance.toLocaleString()} EGP` : '—'}
        </p>
        {SHOW_TEST_TOOLS && (
          <div className="toolbar is-flush mt-2">
            <Button
              variant="primary"
              disabled={!balance || balance < 200}
              onClick={() => handleSettlement('payment', 200, 'Schedule fee wallet payment')}
            >
              Pay 200 EGP from wallet
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleSettlement('deferred_charge', 500, 'Advising balance deferred to next installment')}
            >
              Defer 500 EGP to next installment
            </Button>
            <Button
              variant="secondary"
              onClick={() => handleSettlement('refund', 300, 'Course drop credit adjustment')}
            >
              Simulate 300 EGP refund
            </Button>
          </div>
        )}
      </Card>

      <Card title="Add funds">
        {gatewayAvailable ? (
          <form className="wallet-top-up" onSubmit={startTopUp} noValidate>
            <Field label="Amount (EGP)" name="topUpAmount" type="number" inputMode="numeric" min={TOP_UP_MIN} max={TOP_UP_MAX} step="1"
              value={topUpAmount} onChange={(event) => setTopUpAmount(event.target.value)} disabled={busy}
              hint={`From ${TOP_UP_MIN.toLocaleString()} to ${TOP_UP_MAX.toLocaleString()} EGP. You pay by card on Stripe's secure checkout page.`} error={topUpError} />
            <div className="toolbar" role="group" aria-label="Quick amounts">
              {QUICK_AMOUNTS.map((amount) => (
                <Button key={amount} variant="secondary" disabled={busy} aria-pressed={Number(topUpAmount) === amount}
                  onClick={() => { setTopUpAmount(String(amount)); setTopUpError(''); }}>
                  {amount.toLocaleString()} EGP
                </Button>
              ))}
            </div>
            <div className="toolbar is-flush">
              <Button type="submit" disabled={busy}>{busy ? 'Opening Stripe…' : 'Continue to card payment'}</Button>
            </div>
            {SHOW_TEST_TOOLS && (
              <p className="text-muted text-small mb-0 mt-2">
                Stripe test mode: pay with card 4242 4242 4242 4242, any future expiry date and any CVC. No money is taken.
              </p>
            )}
          </form>
        ) : (
          <p className="mt-0 mb-0">Adding funds by card is not available yet.</p>
        )}
      </Card>

      <Card title="Transaction history">
        <Table
          columns={columns}
          rows={transactions}
          empty="No transactions yet."
        />
        {totalPages > 1 && (
          <div className="pager">
            <Button
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => fetchData(page - 1)}
            >
              ← Previous
            </Button>
            <span className="text-small text-muted">
              Page {page} of {totalPages}
            </span>
            <Button
              variant="secondary"
              disabled={page >= totalPages || loading}
              onClick={() => fetchData(page + 1)}
            >
              Next →
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
