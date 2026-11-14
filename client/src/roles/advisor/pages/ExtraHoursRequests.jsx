import { PageHeader } from '../../../ui';
import ExtraHoursRequestList from '../../shared/components/ExtraHoursRequestList';

// Req 95 - Advisor: the extra-hours requests I made, with their decision and settlement
// status. Each request code opens its status and decision history.

export default function ExtraHoursRequests() {
  return (
    <>
      <PageHeader title="Extra-hours requests" subtitle="Requests you made for your advising students, with the Coordinator's decision and the settlement status." />
      <ExtraHoursRequestList basePath="/advisor/extra-hours-requests" showAdvisor={false} />
    </>
  );
}
