'use client';

import { useEffect } from 'react';
import { useLocale } from '@/components/i18n/I18nProvider';
import { workerUrl } from '@/lib/pwa/route';

// Production only, so `next dev` never sits behind a stale cache.
export default function RegisterSW() {
  const locale = useLocale();
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    // The worker precaches the first visit's language only; others are cached as they're visited. Re-registering the
    // installed script keeps update checks without a reinstall (and a re-precache) on every language switch.
    const sw = navigator.serviceWorker;
    sw.getRegistration('/')
      .then((r) => sw.register(workerUrl((r?.active ?? r?.waiting ?? r?.installing)?.scriptURL, locale), { scope: '/' }))
      .catch((e) => console.warn('Service worker not registered:', e));
  }, [locale]);
  return null;
}
