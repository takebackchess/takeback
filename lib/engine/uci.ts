import { Chess } from "chess.js";
import type { Score } from "../analysis/classify";

/** `second`: the MultiPV 2 score at the final depth (White's side), when MultiPV ≥ 2 was set and a second move exists.
 *  `depth`: the depth the best line reached (absent from callers that don't track it).
 *  `bestAtSecond`: when a time-capped search stopped before the second line reached `depth`, the best line's score at
 *  the depth `second` comes from, so a gap between the two lines compares one depth with itself. */
export type Analysis = { bestUci: string | null; score: Score; pv: string[]; second?: Score; depth?: number; bestAtSecond?: Score };
/** A live search's progress: one entry per MultiPV line, scores from White's side. */
export type Live = { depth: number; lines: { score: Score; pv: string[] }[] };

const SLOW_LINE_MS = 120_000; // how long the engine's file may take to arrive

export const pickEngineFile = (isolated: boolean): string =>
  isolated
    ? "/engine/stockfish-19-lite.js"
    : "/engine/stockfish-19-lite-single.js";

/** undefined: not a bestmove line; null: `bestmove (none)`; else the UCI move. */
export function parseBestMove(line: string): string | null | undefined {
  const m = /^bestmove\s+(\S+)/.exec(line.trim());
  if (!m) return undefined;
  return m[1] === "(none)" ? null : m[1];
}

export function validateFen(fen: string): boolean {
  try {
    new Chess(fen);
    // the side NOT to move must not be in check: flip the turn and test again
    const f = fen.trim().split(/\s+/);
    f[1] = f[1] === "w" ? "b" : "w";
    f[3] = "-";
    return !new Chess(f.join(" ")).inCheck();
  } catch {
    return false;
  }
}

export type WorkerLike = Pick<Worker, "postMessage" | "terminate"> & {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
};

export class Engine {
  private ready: Promise<void>;
  private waiters: Array<{ re: RegExp; done: () => void }> = [];
  private pending: {
    resolve: (a: Analysis) => void;
    reject: (e: Error) => void;
    started: boolean;
    white: boolean;
    score: Score;
    pv: string[];
    depth: number;
    capped: boolean; // `go … movetime`: may stop mid-depth
    prev?: { score: Score; depth: number }; // the best line at the last depth before `depth`
    second?: { score: Score; depth: number };
    live?: { depth: number; lines: { score: Score; pv: string[] }[]; on: (l: Live) => void };
  } | null = null;
  private failed: Error | null = null;
  private up = false; // it has answered the handshake
  private late = new AbortController(); // stops our own fetch of its file
  private stale = 0; // bestmove lines still owed by searches we stopped

  private timer: ReturnType<typeof setTimeout>;

  constructor(
    private worker: WorkerLike,
    handshakeTimeoutMs = 15000,
  ) {
    worker.onmessage = (e) => this.onLine(String(e.data));
    worker.onerror = (e) => {
      clearTimeout(this.timer);
      this.failed = new Error(e.message ? `engine failed: ${e.message}` : "engine failed to load");
      this.pending?.reject(this.failed);
      this.pending = null;
    };
    // a failed wasm load may never reach onerror, so don't wait forever
    this.timer = this.giveUpAfter(handshakeTimeoutMs);
    this.ready = this.expect("uci", /^uciok/)
      .then(() => this.expect("isready", /^readyok/))
      .then(() => { this.up = true; clearTimeout(this.timer); this.late.abort(); });
  }

  /** The wait counts from when the engine's file is here: on a slow line the download alone can take longer (261). */
  private giveUpAfter(ms: number, arrived = false): ReturnType<typeof setTimeout> {
    return setTimeout(async () => {
      let here = false;
      if (!arrived) {
        this.timer = setTimeout(() => this.late.abort(), SLOW_LINE_MS);
        const file = pickEngineFile(!!globalThis.crossOriginIsolated).replace(".js", ".wasm");
        here = await fetch(file, { signal: this.late.signal }).then(async (r) => r.ok && !!(await r.arrayBuffer())).catch(() => false);
        if (this.up || this.failed) return;
        clearTimeout(this.timer);
      }
      if (here) { this.timer = this.giveUpAfter(ms, true); return; }
      this.failed = new Error("engine did not start");
      this.pending?.reject(this.failed);
      this.pending = null;
    }, ms);
  }

  private expect(cmd: string, re: RegExp): Promise<void> {
    return new Promise((done) => {
      this.waiters.push({ re, done });
      this.worker.postMessage(cmd);
    });
  }

  private onLine(line: string) {
    const w = this.waiters[0];
    if (w?.re.test(line)) {
      this.waiters.shift();
      w.done();
      return;
    }
    const move = parseBestMove(line);
    if (move === undefined) {
      // scored, non-bound info lines from the current search; stale ones are skipped
      const m =
        /^info .*?depth \d+ .*?score (cp|mate) (-?\d+)(?!.* (?:lower|upper)bound)(?:.* pv (.+))?/.exec(
          line,
        );
      const p = this.pending;
      if (m && !this.stale && p?.started) {
        const v = Number(m[2]) * (p.white ? 1 : -1);
        const score: Score = m[1] === "cp" ? { cp: v } : { mate: v };
        const pv = m[3]?.trim().split(/\s+/) ?? [];
        const k = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
        const depth = Number(/ depth (\d+)/.exec(line)![1]);
        if (k === 1) {
          if (depth > p.depth && p.depth > 0) p.prev = { score: p.score, depth: p.depth };
          p.score = score; p.pv = pv; p.depth = depth;
        }
        if (k === 2) p.second = { score, depth };
        if (p.live) {
          // a new depth starts its lines afresh, so a shallower line never sits under a deeper one
          if (depth !== p.live.depth && k === 1) { p.live.depth = depth; p.live.lines = []; }
          p.live.lines[k - 1] = { score, pv };
          p.live.on({ depth: p.live.depth, lines: p.live.lines.filter(Boolean) });
        }
      }
      return;
    }
    if (this.stale > 0) {
      this.stale--; // belongs to a stopped search
      return;
    }
    const p = this.pending;
    this.pending = null;
    // a second line from a shallower depth than the best line's is stale. A search stopped by its clock mid-depth
    // reports the second line one depth back (Stockfish prints its previous score): it counts with the best line's
    // score from that same depth, so a gap never compares two depths
    const s = p?.second;
    const same = !!s && s.depth === p!.depth;
    const back = !same && !!s && p!.capped && p!.prev?.depth === s.depth;
    p?.resolve({ bestUci: move, score: p.score, pv: p.pv, ...((same || back) && { second: s!.score }),
      ...(back && { bestAtSecond: p.prev!.score }), depth: p.depth });
  }

  /** Searches to `depth`; with `movetimeMs`, stops sooner when that time runs out (the result's `depth` says how far it got). */
  analyse(fen: string, depth: number, movetimeMs?: number): Promise<Analysis> {
    return this.search(fen, `go depth ${depth}${movetimeMs ? ` movetime ${movetimeMs}` : ""}`);
  }

  /** Searches to a depth or for a time, reporting every scored line as it arrives. Set MultiPV first for several lines.
   *  `searchmoves` (UCI) limits the search to those moves. */
  watch(fen: string, limit: { depth: number; searchmoves?: string[] } | { movetime: number }, on: (l: Live) => void): Promise<Analysis> {
    const only = 'depth' in limit && limit.searchmoves?.length ? ` searchmoves ${limit.searchmoves.join(' ')}` : '';
    return this.search(fen, 'depth' in limit ? `go depth ${limit.depth}${only}` : `go movetime ${limit.movetime}`, on);
  }

  /** Posted after the handshake, in call order. */
  setOption(name: string, value: string | number | boolean) {
    void this.ready.then(() => this.worker.postMessage(`setoption name ${name} value ${value}`));
  }

  async play(fen: string, movetimeMs: number): Promise<string | null> {
    return (await this.search(fen, `go movetime ${movetimeMs}`)).bestUci;
  }

  private async search(fen: string, goCommand: string, on?: (l: Live) => void): Promise<Analysis> {
    if (this.failed) throw this.failed;
    if (!validateFen(fen)) throw new Error("invalid fen");
    this.halt();
    let resolve!: (a: Analysis) => void;
    let reject!: (e: Error) => void;
    const result = new Promise<Analysis>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const mine = {
      resolve,
      reject,
      started: false,
      white: fen.trim().split(/\s+/)[1] !== "b",
      score: {} as Score,
      pv: [] as string[],
      depth: 0,
      capped: goCommand.includes("movetime"),
      second: undefined as { score: Score; depth: number } | undefined,
      live: on && { depth: 0, lines: [], on },
    };
    this.pending = mine;
    await Promise.race([this.ready, result]); // result rejects on error/terminate
    // a newer call may have superseded us while awaiting the handshake
    if (this.pending === mine) {
      mine.started = true;
      this.worker.postMessage(`position fen ${new Chess(fen).fen()}`);
      this.worker.postMessage(goCommand);
    }
    return result;
  }

  /** Stops the current search, if any; its promise rejects with "superseded". */
  halt() {
    if (!this.pending) return;
    if (this.pending.started) {
      this.worker.postMessage("stop");
      this.stale++;
    }
    this.pending.reject(new Error("superseded"));
    this.pending = null;
  }

  async bestMove(fen: string, depth = 12): Promise<string | null> {
    return (await this.analyse(fen, depth)).bestUci;
  }

  newGame() {
    this.worker.postMessage("ucinewgame");
  }

  terminate() {
    clearTimeout(this.timer);
    this.late.abort();
    this.failed = new Error("terminated");
    this.pending?.reject(this.failed);
    this.pending = null;
    this.worker.terminate();
  }
}
