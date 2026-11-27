import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader, Alert, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestHistoryCard,
} from '../../shared/components/ExtraHoursRequestCards';
import { SettlementCard, StudentRecordsCard } from '../components/ExtraHoursSettlement';

// Reqs 90-95 - Advising Student: one extra-hours request with its itemized cost, status and
// history, and (once the Coordinator approved it) the payment choice, receipt and retry.

export default function ExtraHoursRequest() {
  const { id } = useParams();
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledReturn = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/extra-hours-requests/${encodeURIComponent(id)}`);
      setState({ data: res.data, loading: false, error: '' });
    } catch (err) {
      setState({ data: null, loading: false, error: getErrorMessage(err, 'Could not load the extra-hours request') });
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Back from Stripe (?checkout=success|cancel&ref=<record id>): the server asks Stripe what happened
  // and records it once. The query is dropped so a reload does not repeat it.
  useEffect(() => {
    const result = searchParams.get('checkout');
    const ref = searchParams.get('ref');
    if (!result || !ref || handledReturn.current) return;
    handledReturn.current = true;
    setSearchParams({}, { replace: true });
    api.post(`/extra-hours-requests/${encodeURIComponent(id)}/settle/gateway/complete`, { recordId: ref, cancel: result === 'cancel' })
      .then((res) => {
        const tone = res.status === 202 ? 'warning' : res.data.outcome === 'success' || res.data.record?.status === 'Paid' ? 'success'
          : res.data.outcome === 'failure' ? 'error' : 'info';
        toast[tone](res.data.message);
      })
      .catch((err) => toast.error(getErrorMessage(err, 'Could not check the payment with Stripe')))
      .finally(load);
  }, [searchParams, setSearchParams, id, toast, load]);

  const back = <Link className="btn btn-secondary" to="/advising-student/extra-hours">Back to extra hours</Link>;
  if (state.loading) return <><PageHeader title="Extra-hours request" actions={back} /><PageLoader>Loading the extra-hours request…</PageLoader></>;
  if (state.error) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{state.error}</Alert></>;

  const { request: r, records, settlement } = state.data;
  return (
    <>
      <PageHeader
        title={<>Extra-hours request <span className="text-nowrap">{r.code}</span></>}
        subtitle={r.term ? `${r.term.name} ${r.term.academicYear}` : undefined}
        meta={<RequestStatusBadges request={r} />}
        actions={back}
      />
      <RequestCostCard request={r} />
      <SettlementCard request={r} settlement={settlement} onChanged={load} />
      <StudentRecordsCard requestId={r._id} records={records} settlement={settlement} onChanged={load} />
      <RequestHistoryCard request={r} />
      <RequestOverviewCard request={r} showStudent={false} />
    </>
  );
}
