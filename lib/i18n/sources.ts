import { readdirSync } from 'node:fs';
import { join, sep } from 'node:path';

// Source files under app/ and components/, as forward-slash paths, for the rtl and links tests.
export function sourceFiles(dir = '', roots = ['app', 'components']): string[] {
  return roots.flatMap((r) => readdirSync(join(dir, r), { withFileTypes: true }).flatMap((e) => {
    const p = join(r, e.name);
    return e.isDirectory() ? sourceFiles(dir, [p]) : /\.tsx?$/.test(e.name) && !e.name.includes('.test.') ? [p.split(sep).join('/')] : [];
  }));
}
