import type { Metadata } from 'next';
import { AdminScreen } from '../../../screens/AdminScreen';

export const metadata: Metadata = {
  title: 'Admin | Kolkata Go',
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AdminScreen />;
}
