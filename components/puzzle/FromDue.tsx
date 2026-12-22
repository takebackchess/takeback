'use client';

import { useSyncExternalStore } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';

const never = () => () => {};

/** On a drill page opened from the review queue (`?from=due`): the way back to it. */
export default function FromDue() {
  const t = useT();
  const from = useSyncExternalStore(never, () => new URLSearchParams(location.search).get('from') === 'due', () => false);
  return from && <ButtonLink variant="quiet" href="/due">{t('due.back')}</ButtonLink>;
}
