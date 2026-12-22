'use client';

import ResetOnHide from '@/components/ResetOnHide';
import RunPage from '@/components/puzzle/RunPage';

export default function RacePage() {
  return <ResetOnHide><RunPage mode="race" /></ResetOnHide>;
}
