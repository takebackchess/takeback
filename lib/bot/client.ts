// Turbopack needs the literal `new URL(..., import.meta.url)` form (plan ruling 5).
export function createBotWorker(): Worker {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
}
