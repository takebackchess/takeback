import { expect, it } from 'vitest';
import { readdirSync } from 'node:fs';

// next.config.ts sends every *.css through Tailwind as plain CSS, so in the live build (Turbopack) a CSS module loses its
// class names. Local webpack builds don't show it: Otto was white here and black on the preview.
it('no CSS modules: their class names are undefined in the live build', () => {
  const found = ['app', 'components'].flatMap((d) => readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith('.module.css')));
  expect(found).toEqual([]);
});
