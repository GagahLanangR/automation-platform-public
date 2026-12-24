import { Metadata } from 'next';
import { CreateScenariosV2Page } from '@/components/create-scenarios-v2/create-scenarios-v2-page';

export const metadata: Metadata = {
  title: 'Create Scenarios (v2) | NovaAssure',
  description: 'AI-First Test Scenario Generator',
};

export default function Page() {
  return <CreateScenariosV2Page />;
}
