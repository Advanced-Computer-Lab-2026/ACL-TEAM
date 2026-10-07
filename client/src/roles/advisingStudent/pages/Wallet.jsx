import { useState, useEffect, useCallback } from 'react';
import { PageHeader, Card, Table, Alert, Badge, Button } from '../../../ui';
import api from '../../../api';

// Req 89 - Advising Student
export default function Wallet() {
  const [balance, setBalance] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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

  if (loading && balance === null) return <PageHeader title="Wallet" subtitle="Loading…" />;
  if (error) return <><PageHeader title="Wallet" /><Alert kind="error">{error}</Alert></>;

  const columns = [
    {
      key: 'createdAt',
      header: 'Date',
      render: (r) => new Date(r.createdAt).toLocaleDateString(),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => (
        <Badge tone={r.type === 'refund' ? 'success' : 'warning'}>
          {r.type}
        </Badge>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      render: (r) => (
        <span style={{ fontWeight: 500, color: r.type === 'refund' ? 'var(--color-success)' : 'var(--color-danger)' }}>
          {r.type === 'refund' ? '+' : '−'}{r.amount.toLocaleString()} EGP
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

      <Card title="Current balance">
        <p style={{ fontSize: '2rem', fontWeight: 700, margin: 0, color: 'var(--color-primary)' }}>
          {balance != null ? `${balance.toLocaleString()} EGP` : '—'}
        </p>
      </Card>

      <Card title="Transaction history">
        <Table
          columns={columns}
          rows={transactions}
          empty="No transactions yet."
        />
        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginTop: '1rem' }}>
            <Button
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => fetchData(page - 1)}
            >
              ← Previous
            </Button>
            <span style={{ display: 'flex', alignItems: 'center', fontSize: '0.875rem', color: 'var(--color-muted)' }}>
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
