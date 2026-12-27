import { describe, expect, it, vi } from "vitest";
import { type Live, Engine, parseBestMove, pickEngineFile, validateFen } from "./uci";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function fakeWorker(autoReady = true) {
  const sent: string[] = [];
  const w = {
    sent,
    onmessage: null as ((e: MessageEvent) => void) | null,
    postMessage(m: string) {
      sent.push(m);
      if (autoReady && m === "uci") queueMicrotask(() => w.emit("uciok"));
      if (autoReady && m === "isready") queueMicrotask(() => w.emit("readyok"));
    },
    terminate() {},
    onerror: null as ((e: ErrorEvent) => void) | null,
    emit(line: string) {
      w.onmessage?.({ data: line } as MessageEvent);
    },
  };
  return w;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("pickEngineFile", () => {
  it("picks by isolation", () => {
    expect(pickEngineFile(true)).toMatch(/stockfish-19-lite\.js$/);
    expect(pickEngineFile(false)).toMatch(/-lite-single\.js$/);
  });
});

describe("parseBestMove", () => {
  it("parses", () => {
    expect(parseBestMove("bestmove e2e4 ponder e7e5")).toBe("e2e4");
    expect(parseBestMove("bestmove (none)")).toBeNull();
    expect(parseBestMove("info depth 1")).toBeUndefined();
  });
});

describe("validateFen", () => {
  it("validates", () => {
    expect(validateFen("8/8/8/8/8/8/8/8 w - - 0 1")).toBe(false);
    expect(validateFen(START)).toBe(true);
  });

  it("rejects positions where the side not to move is in check", () => {
    expect(validateFen("k7/8/8/8/8/8/8/R6K w - - 0 1")).toBe(false);
  });
});

describe("Engine", () => {
  it("resolves the best move after handshake", async () => {
    const w = fakeWorker();
    const p = new Engine(w).bestMove(START);
    await tick();
    w.emit("info depth 3 score cp 20");
    w.emit("bestmove g1f3");
    expect(await p).toBe("g1f3");
    expect(w.sent).toContain(`position fen ${START}`);
    expect(w.sent).toContain("go depth 12");
    expect(w.sent.filter((m) => m === "uci")).toHaveLength(1);
  });

  it("resolves null for bestmove (none)", async () => {
    const w = fakeWorker();
    const p = new Engine(w).bestMove(START);
    await tick();
    w.emit("bestmove (none)");
    expect(await p).toBeNull();
  });

  it("supersede during handshake sends no stop", async () => {
    const w = fakeWorker();
    const e = new Engine(w);
    const first = e.bestMove(START);
    first.catch(() => {});
    const second = e.bestMove(START, 8);
    await expect(first).rejects.toThrow("superseded");
    await tick();
    expect(w.sent).not.toContain("stop");
    w.emit("bestmove d2d4");
    expect(await second).toBe("d2d4");
    expect(w.sent.filter((m) => m.startsWith("go"))).toEqual(["go depth 8"]);
  });

  it("supersede: stops, rejects first, discards the stale bestmove", async () => {
    const w = fakeWorker();
    const e = new Engine(w);
    const first = e.bestMove(START);
    first.catch(() => {});
    await tick();
    const second = e.bestMove(START, 8);
    await expect(first).rejects.toThrow("superseded");
    expect(w.sent).toContain("stop");
    await tick();
    w.emit("bestmove a2a3"); // stale, from the stopped search
    w.emit("bestmove d2d4");
    expect(await second).toBe("d2d4");
    expect(w.sent).toContain("go depth 8");
  });

  it("worker load error before handshake rejects pending and future calls", async () => {
    const w = fakeWorker(false);
    const e = new Engine(w);
    const p = e.bestMove(START);
    p.catch(() => {});
    w.onerror?.({ message: "boom" } as ErrorEvent);
    await expect(p).rejects.toThrow("boom");
    await expect(e.bestMove(START)).rejects.toThrow("boom");
  });

  it("terminate during handshake rejects pending", async () => {
    const e = new Engine(fakeWorker(false));
    const p = e.bestMove(START);
    p.catch(() => {});
    e.terminate();
    await expect(p).rejects.toThrow("terminated");
  });

  it("terminate rejects a pending search", async () => {
    const w = fakeWorker();
    const e = new Engine(w);
    const p = e.bestMove(START);
    p.catch(() => {});
    await tick();
    e.terminate();
    await expect(p).rejects.toThrow("terminated");
  });

  it("handshake timeout rejects pending and future calls", async () => {
    vi.useFakeTimers();
    try {
      const e = new Engine(fakeWorker(false), 1000);
      const p = e.bestMove(START);
      const assertion = expect(p).rejects.toThrow("engine did not start");
      await vi.advanceTimersByTimeAsync(1000);
      await assertion;
      await expect(e.bestMove(START)).rejects.toThrow("engine did not start");
    } finally {
      vi.useRealTimers();
    }
  });

  describe("analyse", () => {
    const run = async (fen: string, lines: string[]) => {
      const w = fakeWorker();
      const p = new Engine(w).analyse(fen, 10);
      await tick();
      lines.forEach((l) => w.emit(l));
      return { r: await p, w };
    };
    const BLACK = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1";

    it("converts black-to-move cp to white POV and returns pv", async () => {
      const { r } = await run(BLACK, [
        "info depth 10 score cp 50 pv e7e5 g1f3",
        "bestmove e7e5",
      ]);
      expect(r).toEqual({
        bestUci: "e7e5",
        score: { cp: -50 },
        pv: ["e7e5", "g1f3"],
        depth: 10,
      });
    });

    it("keeps white mate sign, flips black mate", async () => {
      expect(
        (
          await run(START, [
            "info depth 5 score mate 2 pv e2e4",
            "bestmove e2e4",
          ])
        ).r.score,
      ).toEqual({ mate: 2 });
      expect(
        (
          await run(BLACK, [
            "info depth 5 score mate 3 pv e7e5",
            "bestmove e7e5",
          ])
        ).r.score,
      ).toEqual({ mate: -3 });
    });

    it("ignores bound and unscored info lines", async () => {
      const { r } = await run(START, [
        "info depth 9 score cp 10 pv e2e4",
        "info depth 10 score cp 99 lowerbound pv d2d4",
        "info depth 10 score cp 98 upperbound pv d2d4",
        "info string hello",
        "info currmove e2e4 currmovenumber 1",
        "bestmove e2e4",
      ]);
      expect(r.score).toEqual({ cp: 10 });
      expect(r.pv).toEqual(["e2e4"]);
    });

    it("watch streams MultiPV lines per depth, white POV, and resolves on bestmove", async () => {
      const w = fakeWorker();
      const seen: Live[] = [];
      const p = new Engine(w).watch(BLACK, { depth: 20 }, (l) => seen.push(structuredClone(l)));
      await tick();
      [
        "info depth 1 seldepth 1 multipv 1 score cp 30 pv e7e5",
        "info depth 1 seldepth 1 multipv 2 score cp 10 pv c7c5",
        "info depth 2 seldepth 3 multipv 1 score cp 20 lowerbound pv d7d5",
        "info depth 2 seldepth 3 multipv 1 score mate 4 pv d7d5 e2e4",
        "bestmove d7d5",
      ].forEach((l) => w.emit(l));
      const r = await p;
      expect(seen.at(1)).toEqual({ depth: 1, lines: [{ score: { cp: -30 }, pv: ["e7e5"] }, { score: { cp: -10 }, pv: ["c7c5"] }] });
      expect(seen.at(-1)).toEqual({ depth: 2, lines: [{ score: { mate: -4 }, pv: ["d7d5", "e2e4"] }] });
      expect(r.score).toEqual({ mate: -4 });
      expect(r.second).toBeUndefined(); // depth 1's second line is stale once depth 2 has only one
    });

    it("watch limits the search to `searchmoves`", async () => {
      const w = fakeWorker();
      void new Engine(w).watch(BLACK, { depth: 16, searchmoves: ["e7e5", "c7c5"] }, () => {}).catch(() => {});
      await tick();
      expect(w.sent.filter((m) => m.startsWith("go"))).toEqual(["go depth 16 searchmoves e7e5 c7c5"]);
    });

    it("analyse keeps the second line's score from the final depth, white POV", async () => {
      const w = fakeWorker();
      const p = new Engine(w).analyse(BLACK, 2);
      await tick();
      [
        "info depth 1 seldepth 1 multipv 1 score cp 30 pv e7e5",
        "info depth 1 seldepth 1 multipv 2 score cp 10 pv c7c5",
        "info depth 2 seldepth 3 multipv 1 score cp 40 pv e7e5",
        "info depth 2 seldepth 3 multipv 2 score cp -200 pv f7f6",
        "bestmove e7e5",
      ].forEach((l) => w.emit(l));
      const r = await p;
      expect(r.score).toEqual({ cp: -40 });
      expect(r.second).toEqual({ cp: 200 });
    });

    it("analyse with a time cap: sends movetime, says the depth reached, keeps a second line one depth back", async () => {
      const w = fakeWorker();
      const p = new Engine(w).analyse(START, 20, 3000);
      await tick();
      expect(w.sent.filter((m) => m.startsWith("go"))).toEqual(["go depth 20 movetime 3000"]);
      [
        "info depth 16 seldepth 20 multipv 1 score cp 30 pv e2e4",
        "info depth 16 seldepth 20 multipv 2 score cp 10 pv d2d4",
        "info depth 17 seldepth 22 multipv 1 score cp 35 pv e2e4",
        "info depth 16 seldepth 20 multipv 2 score cp 10 pv d2d4", // stopped by the clock: printed one depth back
        "bestmove e2e4",
      ].forEach((l) => w.emit(l));
      const r = await p;
      // the second line pairs with the best line's score from its own depth, 16
      expect(r).toMatchObject({ score: { cp: 35 }, second: { cp: 10 }, bestAtSecond: { cp: 30 }, depth: 17 });
    });

    it("a second line two depths back, or one back without a time cap, is dropped", async () => {
      const lines = (d: number) => [
        `info depth ${d - 2} seldepth 20 multipv 1 score cp 30 pv e2e4`,
        `info depth ${d - 2} seldepth 20 multipv 2 score cp 10 pv d2d4`,
        `info depth ${d - 1} seldepth 20 multipv 1 score cp 32 pv e2e4`,
        `info depth ${d} seldepth 22 multipv 1 score cp 35 pv e2e4`,
        "bestmove e2e4",
      ];
      const w = fakeWorker();
      const p = new Engine(w).analyse(START, 20, 3000);
      await tick();
      lines(17).forEach((l) => w.emit(l));
      expect((await p).second).toBeUndefined();
      const w2 = fakeWorker();
      const p2 = new Engine(w2).analyse(START, 17);
      await tick();
      lines(17).filter((l) => !l.includes(" 32 ")).forEach((l) => w2.emit(l.replace("depth 15", "depth 16")));
      const r2 = await p2;
      expect(r2.second).toBeUndefined();
      expect(r2.bestAtSecond).toBeUndefined();
    });

    it("error then the handshake timer keeps the original error", async () => {
      vi.useFakeTimers();
      try {
        const w = fakeWorker(false);
        const e = new Engine(w, 1000);
        w.onerror?.({ message: "boom" } as ErrorEvent);
        await vi.advanceTimersByTimeAsync(15000);
        await expect(e.analyse(START, 5)).rejects.toThrow("boom");
      } finally {
        vi.useRealTimers();
      }
    });

    it("waits for a file still on its way, and gives up once it is here and nothing answers (261)", async () => {
      vi.useFakeTimers();
      let arrive!: (r: Response) => void;
      vi.stubGlobal("fetch", (_: string, init: RequestInit) => new Promise<Response>((ok, no) => { arrive = ok; init.signal!.onabort = () => no(new Error("aborted")); }));
      try {
        const said: string[] = [];
        const start = async (ms: number) => { const e = new Engine(fakeWorker(false), 1000); e.analyse(START, 5).catch((x: Error) => said.push(x.message)); await vi.advanceTimersByTimeAsync(ms); };
        await start(30_000);
        expect(said).toEqual([]); // still loading
        arrive(new Response("wasm"));
        await vi.advanceTimersByTimeAsync(900);
        expect(said).toEqual([]); // here: its second to answer begins
        await vi.advanceTimersByTimeAsync(200);
        expect(said).toEqual(["engine did not start"]);
        await start(1000);
        arrive(new Response(null, { status: 404 }));
        await vi.advanceTimersByTimeAsync(0);
        expect(said).toHaveLength(2); // no file: said at once
        await start(122_000); // it never comes
        expect(said).toHaveLength(3);
      } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    });

    it("rejects an invalid fen without posting position", async () => {
      const w = fakeWorker();
      await expect(new Engine(w).analyse("nonsense", 5)).rejects.toThrow(
        "invalid fen",
      );
      expect(w.sent.some((m) => m.startsWith("position"))).toBe(false);
    });

    it("newGame posts ucinewgame", () => {
      const w = fakeWorker();
      new Engine(w).newGame();
      expect(w.sent).toContain("ucinewgame");
    });
  });
});

describe("Engine setOption and play", () => {
  it("posts setoption after isready, then go movetime", async () => {
    const w = fakeWorker();
    const e = new Engine(w);
    e.setOption("UCI_Elo", 1500);
    expect(w.sent).not.toContain("setoption name UCI_Elo value 1500");
    await tick();
    expect(w.sent.indexOf("setoption name UCI_Elo value 1500")).toBeGreaterThan(w.sent.indexOf("isready"));
    const p = e.play(START, 500);
    await tick();
    expect(w.sent).toContain("go movetime 500");
    w.emit("bestmove e2e4");
    expect(await p).toBe("e2e4");
  });
});
