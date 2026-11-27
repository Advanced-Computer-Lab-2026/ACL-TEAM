import { useEffect, useState } from 'react';
import { PageHeader, Card, Alert, EmptyState, PageLoader } from '../../../ui';
import api from '../../../api';

// Req 15 - Advising Student: view the name and GUC email of my assigned advisor
export default function MyAdvisor() {
  const [advisor, setAdvisor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/my-advisor')
      .then(({ data }) => setAdvisor(data.advisor))
      .catch((err) => setError(err.response?.data?.message || 'Could not load your advisor'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <PageHeader title="My advisor" subtitle="Your assigned academic advisor" />

      {loading && <PageLoader>Loading your advisor…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {!loading && !error && (advisor ? (
        <Card title="Advisor">
          <p><strong>Name:</strong> {advisor.fullName}</p>
          <p><strong>GUC email:</strong> <a href={`mailto:${advisor.email}`}>{advisor.email}</a></p>
        </Card>
      ) : (
        <EmptyState>You have not been assigned an advisor yet. Please contact the coordinator.</EmptyState>
      ))}
    </>
  );
}