import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Takeback',
    short_name: 'Takeback',
    description: 'Local-first chess training',
    start_url: '/',
    lang: 'en', // the default locale; the others live under /ru, /de, /es in the same app
    display: 'standalone',
    background_color: '#f5f6f1',
    theme_color: '#1d5a3c',
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png' },
      { src: '/icon/maskable', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
