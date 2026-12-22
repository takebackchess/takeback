import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assetRefsIn, staleAssets } from './assets';

const O = 'http://localhost:3000';
const a = (p: string) => O + '/_next/static/' + p;

describe('staleAssets', () => {
  it('keeps what a cached page, or a live script or stylesheet, refers to; drops the rest', () => {
    const html = ['<script src="/_next/static/chunks/new.js"></script><link href="/_next/static/chunks/app.css">'];
    const urls = [a('chunks/new.js'), a('chunks/app.css'), a('chunks/lazy.js'), a('media/font.woff2'), a('chunks/old.js'), a('media/old.woff2'), O + '/engine/sf.wasm', O + '/memory/real.json'];
    const text = {
      [a('chunks/new.js')]: 'load("static/chunks/lazy.js")',
      [a('chunks/app.css')]: '@font-face{src:url(../media/font.woff2)}',
      [a('chunks/old.js')]: 'load("static/chunks/never-mind.js")', // an unreferenced file's references don't count
    };
    expect(staleAssets(html, urls, text)).toEqual([a('chunks/old.js'), a('media/old.woff2')]);
  });

  it("keeps a live stylesheet's font in Vercel's immutable folder", () => {
    const css = a('immutable/chunks/app.css'), font = a('immutable/media/f.woff2');
    expect(staleAssets(['<link href="/_next/static/immutable/chunks/app.css">'], [css, font], { [css]: 'src:url(../media/f.woff2)' })).toEqual([]);
  });

  it('with no cached pages, every /_next/static asset is stale', () => {
    expect(staleAssets([], [a('chunks/x.js'), O + '/engine/sf.js'])).toEqual([a('chunks/x.js')]);
  });

});

describe('assetRefsIn', () => {
  it('finds lazy chunks in scripts and fonts in stylesheets, once each', () => {
    const js = 'e.l("static/chunks/a-b.js");e.l("static/chunks/a-b.js");e.l("static/chunks/c.css");x="/_next/static/media/i.png"';
    expect(assetRefsIn(js, '/_next/static/chunks/p.js')).toEqual(['/_next/static/chunks/a-b.js', '/_next/static/chunks/c.css', '/_next/static/media/i.png']);
    expect(assetRefsIn('@font-face{src:url(../media/f.p.woff2) format("woff2")}', '/_next/static/chunks/p.css')).toEqual(['/_next/static/media/f.p.woff2']);
    expect(assetRefsIn('static/other/x.js /engine/sf.js', '/_next/static/chunks/p.js')).toEqual([]);
  });

  it('keeps percent-encoded route folders whole (webpack names page chunks app/%5Blocale%5D/...)', () => {
    expect(assetRefsIn('"static/chunks/app/%5Blocale%5D/games/%5Bid%5D/page-1.js\\"', '/_next/static/chunks/p.js')).toEqual(['/_next/static/chunks/app/%5Blocale%5D/games/%5Bid%5D/page-1.js']);
  });

  it("finds them in Vercel's immutable folder too", () => {
    expect(assetRefsIn('e.v(t=>Promise.all(["static/immutable/chunks/a.js"]))', '/_next/static/immutable/chunks/p.js')).toEqual(['/_next/static/immutable/chunks/a.js']);
    expect(assetRefsIn('src:url(../media/f.woff2)', '/_next/static/immutable/chunks/p.css')).toEqual(['/_next/static/immutable/media/f.woff2']);
  });
});

describe('public/sw.js', () => {
  const ts = readFileSync(new URL('./assets.ts', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
  for (const name of ['staleAssets', 'assetRefsIn']) {
    it(`has the same ${name}`, () => {
      const body = (src: string) => {
        const m = src.match(new RegExp(`// BEGIN ${name}[\\s\\S]*?\\)[^{]*\\{([\\s\\S]*)\\}\\s*// END ${name}`));
        expect(m).not.toBeNull();
        return m![1].replace(/\s+/g, ' ').trim();
      };
      expect(body(js)).toBe(body(ts));
    });
  }
});
