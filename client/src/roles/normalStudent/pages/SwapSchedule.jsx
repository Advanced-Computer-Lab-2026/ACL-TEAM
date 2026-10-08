import { useEffect, useState } from 'react';
import { Alert, Card, EmptyState, PageHeader } from '../../../ui';
import api from '../../../api';
import WeeklySchedule from '../../shared/components/WeeklySchedule';

// Req 34 - view eligible destination groups and their complete weekly schedules.
// Selecting or requesting a swap is a separate workflow.
export default function SwapSchedule() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api.get('/schedule-swaps/eligible')
      .then(({ data: result }) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(err.response?.data?.message || 'Could not load eligible schedule groups'); });
    return () => { cancelled = true; };
  }, []);

  const deadline = data?.term?.swapDeadline ? new Date(data.term.swapDeadline).toLocaleString() : null;

  return (
    <>
      <PageHeader title="Swap schedule" subtitle="Review eligible destination groups before requesting a whole-schedule swap." />
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Alert>Loading eligible destination groups...</Alert>}
      {data && !data.term && <EmptyState>There is no active academic term.</EmptyState>}
      {data?.term && (
        <>
          <Alert kind="info">
            Eligible groups are available until {deadline}. This page only shows the available schedules; it does not change your registration.
          </Alert>
          {!data.groups.length ? (
            <EmptyState>No eligible destination groups are currently available.</EmptyState>
          ) : data.groups.map((group) => {
            return (
              <Card key={group.id} title={`Group ${group.groupNumber}`}>
                <p>{group.name} · {data.term.name} {data.term.academicYear}</p>
                <WeeklySchedule courses={group.courses} title="Weekly schedule" ariaLabel={`Weekly schedule for group ${group.groupNumber}`} />
              </Card>
            );
          })}
        </>
      )}
    </>
  );
}
