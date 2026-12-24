import { Metadata } from 'next';
import { RequirementsPage } from '@/components/requirements/requirements-page';

export const metadata: Metadata = {
  title: 'Requirement Intelligence | NovaAssure',
  description: 'Requirement → acceptance criteria → test case tertaut → coverage',
};

export default function Page() {
  return <RequirementsPage />;
}
