"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useT } from "@/components/i18n/I18nProvider";
import { Engine, pickEngineFile, validateFen } from "@/lib/engine/uci";

const MATE_IN_ONE = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1";

export default function EngineDemo() {
  const [fen, setFen] = useState(MATE_IN_ONE);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [build, setBuild] = useState("");
  const [busy, setBusy] = useState(false);
  const engine = useRef<Engine | null>(null);
  const t = useT();

  useEffect(
    () => () => {
      engine.current?.terminate();
      engine.current = null; // <Activity> re-show keeps refs; next click makes a fresh Engine
    },
    [],
  );

  async function run() {
    setResult("");
    if (!validateFen(fen)) {
      setError(t("engine.invalid"));
      return;
    }
    setError("");
    if (!engine.current) {
      const isolated = crossOriginIsolated;
      engine.current = new Engine(new Worker(pickEngineFile(isolated)));
      setBuild(isolated ? "threads" : "single");
    }
    setBusy(true);
    try {
      const move = await engine.current.bestMove(fen);
      setResult(move ?? t("engine.noMove"));
      setBusy(false);
    } catch (e) {
      if ((e as Error).message !== "superseded") {
        setError((e as Error).message);
        setBusy(false);
      }
    }
  }

  return (
    <div className="mt-4">
      <label className="block font-bold" htmlFor="engine-fen">
        FEN
      </label>
      <input
        id="engine-fen"
        className="mt-1 block min-h-11 w-full rounded-sm border border-ink-soft bg-surface px-3 py-2 font-mono text-sm text-ink"
        value={fen}
        onChange={(e) => setFen(e.target.value)}
      />
      <Button variant="primary" className="mt-3" onClick={run}>
        {t("engine.best")}
      </Button>
      {error && (
        <p role="alert" data-testid="engine-error" className="mt-2 text-danger">
          {error}
        </p>
      )}
      <p aria-live="polite" data-testid="engine-result" className="mt-2 min-h-6 font-mono">
        {busy ? t("engine.thinking") : result}
      </p>
      {build && (
        <p data-testid="engine-build" className="text-sm text-ink-soft">
          {build}
        </p>
      )}
    </div>
  );
}
