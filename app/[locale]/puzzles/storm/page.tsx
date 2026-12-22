'use client';

import ResetOnHide from '@/components/ResetOnHide';
import RunPage from '@/components/puzzle/RunPage';

export default function StormPage() {
  return <ResetOnHide><RunPage mode="storm" /></ResetOnHide>;
}
