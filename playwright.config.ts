import { defineConfig } from "@playwright/test";

// E2E_PORT lets a run avoid a server already holding 3000.
const port = Number(process.env.E2E_PORT ?? 3000);

export default defineConfig({
  testDir: "e2e",
  // Workers are blocked so page.route mocks see every request; e2e/pwa.spec.ts opts back in.
  use: { baseURL: `http://localhost:${port}`, serviceWorkers: "block",
    // as someone who asked for everything to stay on the page; e2e/calm.spec.ts starts without these
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${port}`, localStorage: ["show-all", "type-moves", "review-all"].map((k) => ({ name: `blindspot:${k}`, value: "1" })) }] } },
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    port,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
