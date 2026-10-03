import { PageHeader, EmptyState } from '../../../ui';
import AdvisingSystemAdvisors from './AdvisingSystemAdvisors';

// Req 11, 12, 14 - Coordinator
export default function AdvisorManagement() {
  return (
    <>
      <PageHeader title="Advisors" />
      <AdvisingSystemAdvisors />
      <EmptyState>Not built yet.</EmptyState>
    </>
  );
}
