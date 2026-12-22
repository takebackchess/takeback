import { copyFileSync, mkdirSync } from "node:fs";

const src = "node_modules/stockfish/bin";
const dest = "public/engine";
mkdirSync(dest, { recursive: true });
for (const f of ["stockfish-19-lite", "stockfish-19-lite-single"]) {
  for (const ext of [".js", ".wasm"]) {
    copyFileSync(`${src}/${f}${ext}`, `${dest}/${f}${ext}`); // throws if missing
  }
}
