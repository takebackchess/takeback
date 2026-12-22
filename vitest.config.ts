import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  // 5 s (the default) is too short for the tests that read every source file while the machine is busy
  test: { environment: "node", testTimeout: 20_000, include: ["lib/**/*.test.ts", "app/**/*.test.ts", "scripts/**/*.test.mjs"] },
});
