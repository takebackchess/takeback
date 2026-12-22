import { notFound } from 'next/navigation';

// A page's metadata that throws notFound() gets the not-found page's own (its title); without it the 404 keeps the
// layout's plain "Takeback".
export function generateMetadata() {
  notFound();
}

// Unmatched paths under a locale land here, so the 404 renders inside the [locale] root layout (nav, footer, lang).
export default function Missing() {
  notFound();
}
