import { useState, useEffect, useCallback } from 'react';
import { PageHeader, Card, Table, Alert, Badge, Button, formatDate } from '../../../ui';
import api from '../../../api';
import { SHOW_TEST_TOOLS } from '../../../devFlags';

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

  const fetchData = useCallback(async (p) => {
    setLoading(true);
    setError('');
    try {
      const [balRes, txRes] = await Promise.all([
        api.get('/wallet'),
        api.get('/wallet/transactions', { params: { page: p, limit: 15 } }),
      ]);
      setBalance(balRes.data.balance);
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
        <Badge tone={r.type === 'refund' ? 'success' : r.type === 'deferred_charge' ? 'info' : 'warning'}>
          {r.type === 'deferred_charge' ? 'deferred charge' : r.type}
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (r) => (
        <span className={r.type === 'refund' ? 'amount-credit' : 'amount-debit'}>
          {r.type === 'refund' ? '+' : r.type === 'deferred_charge' ? '' : '−'}{r.amount.toLocaleString()} EGP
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
