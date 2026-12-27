import OttoHome from '@/components/otto/OttoHome';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/otto', 'otto.nav', 'otto.meta');

export default function OttoPage() {
  return <main className="pb-16"><OttoHome /></main>;
}
