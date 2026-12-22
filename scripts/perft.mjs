// Deeper perft counts for the bot's move generator (lib/bot/board.ts), with times.
// Node 24+ strips the TypeScript types on import.
import { Position, perft } from "../lib/bot/board.ts";

const CASES = [
  ["start", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 5, 4865609],
  ["kiwipete", "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 4, 4085603],
  ["pos3", "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 5, 674624],
  ["pos4", "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 4, 422333],
  ["pos5", "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 4, 2103487],
];

let failed = false;
for (const [name, fen, depth, want] of CASES) {
  const t = performance.now();
  const got = perft(Position.fromFen(fen), depth);
  const ms = Math.round(performance.now() - t);
  const ok = got === want;
  failed ||= !ok;
  console.log(`${ok ? "ok  " : "FAIL"} ${name} depth ${depth}: ${got}${ok ? "" : ` (want ${want})`} in ${ms} ms`);
}
process.exit(failed ? 1 : 0);
