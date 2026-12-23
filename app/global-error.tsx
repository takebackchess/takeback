'use client';

// The root layout itself failed: no providers, styles or messages can be trusted here, so plain English and inline
// styles. The page's own lang is unknown; the layout's green and paper keep it recognisable.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#7cc8ff', color: '#14110f' }}>
        <div style={{ background: '#fff', height: 56, borderBottom: '4px solid #14110f' }} />
        <main style={{ maxWidth: '36rem', padding: '3rem 1.5rem' }}>
          <h1 style={{ fontSize: '1.75rem', margin: '0 0 1rem' }}>Something went wrong.</h1>
          <p style={{ margin: '0 0 1.5rem' }}>Takeback hit an error. Your data on this device is unchanged.</p>
          <button type="button" onClick={() => retry()}
            style={{ font: 'inherit', fontWeight: 600, padding: '0.6rem 1.25rem', minHeight: 44, borderRadius: 0, border: '4px solid #14110f', background: '#14110f', color: '#fff', cursor: 'pointer' }}>
            Try again
          </button>
          {/* a full load on purpose: the app around a client-side Link is what failed */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <p style={{ marginTop: '1.5rem' }}><a href="/" style={{ color: 'inherit' }}>Back to the home page</a></p>
        </main>
      </body>
    </html>
  );
}
