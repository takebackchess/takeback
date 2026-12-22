// Prints the daily totals (app/api/count), newest day last, with their sums.
// Usage: node --env-file=.env.local scripts/read-counts.mjs [days=14] [production|preview]   (needs KV_REST_API_URL/TOKEN,
// as scripts/read-feedback.mjs does)
const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
if (!url || !token) { console.error("Set KV_REST_API_URL and KV_REST_API_TOKEN."); process.exit(1); }
const days = Number(process.argv[2]) || 14, kind = process.argv[3] ?? "production";
const COUNTS = ["visit", "import", "session", "back", "week2"];
const list = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 864e5).toISOString().slice(0, 10));
const r = await fetch(`${url}/pipeline`, { method: "POST", headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify(list.map((d) => ["HMGET", `blindspot:count:${kind}:${d}`, ...COUNTS])) });
if (!r.ok) { console.error(`Store error: ${r.status}`); process.exit(1); }
const rows = (await r.json()).map((x) => x.result.map(Number));
console.table(Object.fromEntries([...list.map((d, i) => [d, rows[i]]), ["total", COUNTS.map((_, c) => rows.reduce((s, x) => s + x[c], 0))]]
  .map(([d, v]) => [d, Object.fromEntries(COUNTS.map((c, i) => [c, v[i]]))])));
