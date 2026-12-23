import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          // No script-src: the theme script and Next's inline scripts would need nonces.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Spoken moves (lib/speech/voice.ts) use the microphone, so it stays allowed for this site.
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
        ],
      },
    ];
  },
  // The share picture reads these by path, so the build cannot see them: unlisted, it fails online and works here.
  outputFileTracingIncludes: {
    "/*/opengraph-image": [
      "node_modules/@fontsource/sofia-sans-extra-condensed/files/*-latin-800-normal.woff",
      "node_modules/@fontsource/fira-sans-extra-condensed/files/*-cyrillic-800-normal.woff",
      "node_modules/@lichess-org/chessground/assets/chessground.cburnett.css",
    ],
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Local webpack builds only (this machine has no native Turbopack): the same Tailwind loader, so pages render styled.
  ...(process.env.TAILWIND_WEBPACK ? {
    webpack(config: { module: { rules: unknown[] } }) {
      // appended to Next's own CSS rules, so it runs first and Next's CSS handling stays on
      type Rule = { oneOf?: Rule[]; test?: unknown; use?: unknown };
      const walk = (rules: unknown[]) => rules.forEach((r) => {
        const rule = r as Rule;
        if (!rule || typeof rule !== "object") return;
        if (rule.oneOf) walk(rule.oneOf);
        if (Array.isArray(rule.use) && String(rule.test).includes("css") && rule.use.some((u) => JSON.stringify(u).includes("css-loader"))) rule.use.push("@tailwindcss/turbopack");
      });
      walk(config.module.rules);
      return config;
    },
  } : {}),
};

export default nextConfig;
