import { ImageResponse } from 'next/og';
import { IconArt } from '@/lib/pwa/icon-art';

const ICONS = { '192': { size: 192, inset: 0 }, '512': { size: 512, inset: 0 }, maskable: { size: 512, inset: 0.1 } } as const;

export function generateImageMetadata() {
  return Object.entries(ICONS).map(([id, { size }]) => ({ id, contentType: 'image/png', size: { width: size, height: size } }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const { size, inset } = ICONS[(await id) as keyof typeof ICONS] ?? ICONS['192'];
  return new ImageResponse(<IconArt size={size} inset={inset} />, { width: size, height: size });
}
