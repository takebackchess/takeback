// Prints the testers' feedback (app/api/feedback), newest first, from the same Upstash store the app uses.
// Usage: node --env-file=.env.local scripts/read-feedback.mjs [count]   (needs KV_REST_API_URL/TOKEN or
// UPSTASH_REDIS_REST_URL/TOKEN, e.g. from `vercel env pull .env.local`; count defaults to all, at most 2000 are kept)
const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
if (!url || !token) {
  console.error("Set KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).");
  process.exit(1);
}
const count = Number(process.argv[2]) || 0;
// testers write this text: control characters (terminal escapes) are shown, never run, whatever the server let through
const shown = (v) => String(v).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

const r = await fetch(url, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(["LRANGE", "feedback", 0, count ? count - 1 : -1]),
});
const d = await r.json();
if (!r.ok || d.error) {
  console.error(`Store error: ${d.error ?? r.status}`);
  process.exit(1);
}
if (!d.result.length) console.log("No feedback yet.");
for (const raw of d.result) {
  let f;
  try { f = JSON.parse(raw); } catch { console.log(shown(raw), "\n"); continue; }
  const { at, text, ...context } = f;
  console.log(`── ${shown(at)}`);
  console.log(shown(text));
  console.log(Object.entries(context).filter(([, v]) => v).map(([k, v]) => `${shown(k)}: ${shown(v)}`).join("\n"), "\n");
}
