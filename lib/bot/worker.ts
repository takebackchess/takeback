// Bot Web Worker: no React/DOM imports. Protocol: { id, fen, level, seed } -> { id, uci } | { id, uci: null, error }.
import { chooseMove, mulberry32 } from "./levels.ts";

self.onmessage = (e: MessageEvent<{ id: number; fen: string; level: number; seed: number }>) => {
  const { id, fen, level, seed } = e.data;
  try {
    self.postMessage({ id, uci: chooseMove(fen, level, mulberry32(seed)) });
  } catch (err) {
    self.postMessage({ id, uci: null, error: err instanceof Error ? err.message : String(err) });
  }
};
