import { PageHeader, EmptyState } from '../../../ui';
import OfferingManagement from './OfferingManagement'; // Reqs 25-27 (Member 6)

// Req 22, 23, 25, 26, 27 - Administrator
export default function Offerings() {
  return (
    <>
      <PageHeader title="Course offerings" />
      <EmptyState>Not built yet.</EmptyState>
      <OfferingManagement />
    </>
  );
}
