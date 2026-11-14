import { PageHeader } from '../../../ui';
import ExtraHoursRequestList from '../../shared/components/ExtraHoursRequestList';

// Req 84 - Coordinator: view all extra-hours requests and their details.
// Req 85 - Coordinator: search extra-hours requests using a student ID.
// Req 86 - Coordinator: filter them by requesting Advisor, decision, settlement option and status.

export default function ExtraHoursRequests() {
  return (
    <>
      <PageHeader title="Extra-hours requests" subtitle="Requests from Advisors for extra credit hours, with their eligibility checks and itemized cost." />
      <ExtraHoursRequestList basePath="/coordinator/extra-hours-requests" />
    </>
  );
}
