'use client';

import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { statsPath, statsUrl } from '@/lib/siteStats';

const clean = <E extends { url: string }>(event: E): E => ({ ...event, url: statsUrl(event.url) });

/** Vercel's page visits and loading speed; its scripts skip automated browsers. The About page says what is sent
 *  ('visits'). The route is ours: the one the packages' Next.js version works out can hold a shared link's id. */
export default function SiteStats() {
  const path = usePathname(), route = statsPath(path);
  return <><Analytics route={route} path={path} beforeSend={clean} /><SpeedInsights route={route} beforeSend={clean} /></>;
}
