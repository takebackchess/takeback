'use client';

import { useSyncExternalStore } from 'react';
import { dbReplaced, subscribeDbReplaced } from '@/lib/db';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';

/** Shown when another tab upgraded the database and this tab closed its connection. */
export default function DbUpdatedBanner() {
  const t = useT();
  const shown = useSyncExternalStore(subscribeDbReplaced, dbReplaced, () => false);
  if (!shown) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-rule bg-surface px-4 py-3 sm:px-6">
      <p className="font-bold">{t('db.updated')}</p>
      <Button variant="primary" onClick={() => location.reload()}>{t('db.reload')}</Button>
    </div>
  );
}
