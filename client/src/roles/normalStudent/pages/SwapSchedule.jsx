import { useEffect, useState } from 'react';
import { Alert, Button, Card, EmptyState, PageHeader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useNotifications } from '../../../notifications/NotificationsContext';
import WeeklySchedule from '../../shared/components/WeeklySchedule';

// Req 34 - view eligible destination groups and their complete weekly schedules,
// and request or complete a group-based schedule swap.
export default function SwapSchedule() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busyGroupId, setBusyGroupId] = useState('');
  const toast = useToast();
  const { loadList } = useNotifications();

  useEffect(() => {
    let cancelled = false;
    api.get('/schedule-swaps/eligible')
      .then(({ data: result }) => { if (!cancelled) setData(result); })
      .catch((err) => { if (!cancelled) setError(err.response?.data?.message || 'Could not load eligible schedule groups'); });
    return () => { cancelled = true; };
  }, []);

  const triggerSwap = async (groupId, status) => {
    setBusyGroupId(`${groupId}:${status}`);
    try {
      const { data: result } = await api.post('/schedule-swaps', { targetGroupId: groupId, status });
      toast.success(result.message);
      loadList();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not process schedule swap request'));
    } finally {
      setBusyGroupId('');
    }
  };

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
            Eligible groups are available until {deadline}.
          </Alert>
          {!data.groups.length ? (
            <EmptyState>No eligible destination groups are currently available.</EmptyState>
          ) : data.groups.map((group) => {
            return (
              <Card key={group.id} title={`Group ${group.groupNumber}`}>
                <div className="toolbar">
                  <p className="m-0">{group.name} · {data.term.name} {data.term.academicYear}</p>
                  <div className="toolbar is-flush">
                    <Button
                      variant="secondary"
                      disabled={Boolean(busyGroupId)}
                      onClick={() => triggerSwap(group.id, 'open')}
                    >
                      {busyGroupId === `${group.id}:open` ? 'Opening…' : 'Open swap request'}
                    </Button>
                    <Button
                      variant="primary"
                      disabled={Boolean(busyGroupId)}
                      onClick={() => triggerSwap(group.id, 'completed')}
                    >
                      {busyGroupId === `${group.id}:completed` ? 'Completing…' : 'Complete swap'}
                    </Button>
                  </div>
                </div>
                <WeeklySchedule courses={group.courses} title="Weekly schedule" ariaLabel={`Weekly schedule for group ${group.groupNumber}`} />
              </Card>
            );
          })}
        </>
      )}
    </>
  );
}
