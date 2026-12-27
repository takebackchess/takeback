import { test, expect } from "@playwright/test";
import { LOCALES, localeHref } from "../lib/i18n/config";
import { MESSAGES } from "../lib/i18n/messages";
import { PUBLIC_PATHS } from "../lib/site";

const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const meta = (html: string, attr: string, name: string) =>
  decode(html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`))?.[1] ?? "");

test("every public page has a localised title, description and hreflang links", async ({ request }) => {
  for (const path of PUBLIC_PATHS) {
    for (const l of LOCALES) {
      const url = localeHref(l, path);
      const html = await (await request.get(url)).text();
      const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "");
      const area = path === "/" ? null : path.slice(1).replace("/", "."); // /profile/patterns: profile.patterns.title
      const key = ({ about: "about.metaTitle", otto: "otto.nav", more: "home.how.title" } as Record<string, string>)[area ?? ""] ?? `${area}.title`; // not "About Takeback — Takeback"
      const want = area ? `${MESSAGES[l][key]} — Takeback` : `Takeback — ${MESSAGES[l]["meta.description"]}`;
      expect(title, url).toBe(want);
      expect(meta(html, "name", "description").length, url).toBeGreaterThan(20);
      expect(html, url).toContain(`hrefLang="ru" href="https://`);
      expect(meta(html, "property", "og:image"), url).toMatch(/^https:\/\/.+opengraph-image/);
      expect(meta(html, "name", "twitter:card"), url).toBe("summary_large_image");
    }
  }
});

test("/ru/profile is titled with the Russian heading", async ({ request }) => {
  const html = await (await request.get("/ru/profile")).text();
  expect(html).toContain(`<title>${MESSAGES.ru["profile.title"]} — Takeback</title>`);
  expect(html).toContain(`<link rel="alternate" hrefLang="de" href="https://`);
});

test("the home page tells search engines the site's name, and its icons are pictures", async ({ request }) => {
  for (const l of LOCALES) {
    const html = await (await request.get(localeHref(l, "/"))).text();
    const site = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/)![1]);
    expect(site).toMatchObject({ "@context": "https://schema.org", "@type": "WebSite", name: "Takeback" });
    expect(site.url).toMatch(/^https:\/\/[^/]+\/$/);
    for (const [, icon] of html.matchAll(/<link rel="icon" href="([^"]+)"/g)) expect((await request.get(icon)).headers()["content-type"], icon).toMatch(/^image\//);
  }
});

test("/opengraph-image is a 1200×630 PNG in every locale", async ({ request }) => {
  for (const l of LOCALES) {
    const res = await request.get(l === "en" ? "/opengraph-image" : `/${l}/opengraph-image`);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    const png = await res.body();
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  }
});

test("robots.txt and sitemap.xml list the public pages in every locale", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toMatch(/Sitemap: https:\/\/.+\/sitemap\.xml/);
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml.match(/<loc>/g)).toHaveLength(PUBLIC_PATHS.length * LOCALES.length);
  expect(xml).toMatch(/<loc>https:\/\/[^<]+\/de\/profile<\/loc>/);
  expect(xml).not.toContain("/games/");
});
