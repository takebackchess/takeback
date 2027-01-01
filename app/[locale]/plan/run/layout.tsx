import type { ReactNode } from 'react';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/plan/run', 'plan.run.title', 'plan.run.meta');

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
