'use client';

import ResetOnHide from '@/components/ResetOnHide';
import RunPage from '@/components/puzzle/RunPage';

export default function StreakPage() {
  return <ResetOnHide><RunPage mode="streak" /></ResetOnHide>;
}
