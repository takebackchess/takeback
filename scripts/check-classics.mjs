// Replays every classic game with chess.js, and every game lesson built on them: the lines, and each move the words
// quote, in all four languages. Usage: node scripts/check-classics.mjs <classics.json>   (the lessons in lessons/ beside it)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Chess } from "chess.js";

const RESULTS = ["1-0", "0-1", "1/2-1/2"];
export const LOCALES = ["en", "ru", "de", "es"];
const CHAPTERS = ["opening", "build", "combination", "finish"];

/** Returns a list of "<id> ply <n>: <reason>" errors (ply 0 = whole game). */
export function check(json) {
  const errors = [];
  const games = json?.games;
  if (!Array.isArray(games) || games.length !== 8) return [`games: expected 8, got ${games?.length ?? "none"}`];
  const ids = new Set();
  for (const g of games) {
    const id = g.id;
    const err = (ply, reason) => errors.push(`${id} ply ${ply}: ${reason}`);
    if (!id || ids.has(id)) { err(0, "missing or duplicate id"); continue; }
    ids.add(id);
    if (!(g.year < 1960)) err(0, `year ${g.year} is not before 1960`);
    if (!RESULTS.includes(g.result)) err(0, `bad result ${g.result}`);
    if (!g.white || !g.black || !g.event) err(0, "missing white, black or event");
    const chess = new Chess();
    let ok = true;
    for (const [i, san] of (g.moves ?? []).entries()) {
      try { chess.move(san); } catch { err(i + 1, `illegal move ${san}`); ok = false; break; }
    }
    if (!ok) continue;
    const n = g.moves.length;
    const last = g.moves[n - 1] ?? "";
    if (last.endsWith("#") !== chess.isCheckmate()) err(n, `${last} mate mark does not match the position`);
    // The side that just moved is the winner of a decisive game (mate or resignation).
    const mover = chess.turn() === "w" ? "0-1" : "1-0";
    if (g.result === "1/2-1/2" ? chess.isCheckmate() : g.result !== mover) err(n, `result ${g.result} does not match the final position`);
  }
  return errors;
}

const SAN = String.raw`(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?`;
const NUMBERED = String.raw`(?:\d+\.(?:\.\.)?\s?)?${SAN}`;
const RUN = new RegExp(String.raw`(?<![\p{L}\p{N}])${NUMBERED}(?:\s+${NUMBERED})*(?![\p{L}\p{N}+#])`, "gu");
const SQUARE = /^[a-h][1-8]$/;

/** The runs of moves a text quotes ("12... Qb4+ 13. Qxb4"), each a list of { san, ply? } (ply: 0-based, from its number). */
export function quoted(text) {
  return [...text.matchAll(RUN)].map(([run]) => [...run.matchAll(new RegExp(`(?:(\\d+)\\.(\\.\\.)?\\s?)?(${SAN})`, "g"))]
    .map(([, n, dots, san]) => ({ san, ...(n && { ply: (n - 1) * 2 + (dots ? 1 : 0) }) })))
    .filter((run) => !(run.length === 1 && run[0].ply === undefined && SQUARE.test(run[0].san))); // a square's name
}
const squares = (text) => [...new Set([...text.matchAll(/(?<![\p{L}\p{N}])[a-h][1-8](?![\p{L}\p{N}])/gu)].map((m) => m[0]))].sort().join(" ");
const sans = (text) => quoted(text).flat().map((m) => m.san).sort().join(" ");

const play = (fen, moves) => {
  const c = new Chess(fen);
  const out = [];
  for (const m of moves) { try { if (c.move(m).san !== m) return null; } catch { return null; } out.push(c.fen()); }
  return out;
};
// the same position with the other side to move, for "White threatens Qxf7#"
const passed = (fen) => { const [b, turn, castle, , ...rest] = fen.split(" "); return [b, turn === "w" ? "b" : "w", castle, "-", ...rest].join(" "); };

/** Errors in one lesson: `steps` (lessons/<id>.json) and `words` ({ en: lessons/<id>.en.json, … }). */
export function checkLesson(game, steps, words) {
  const errors = [];
  const err = (step, reason) => errors.push(`${game.id} lesson step ${step}: ${reason}`);
  const n = game.moves.length;
  const at = [new Chess().fen()];
  for (const san of game.moves) at.push(play(at[at.length - 1], [san])[0]);
  const yours = game.result === "0-1" ? 1 : 0; // the winner's plies, 0-based, by parity
  for (const l of LOCALES) {
    if (!words[l]) { err(0, `no ${l} words`); continue; }
    if (words[l].steps.length !== steps.length) err(0, `${l} has ${words[l].steps.length} steps, not ${steps.length}`);
    if (words[l].takeaways.length !== 3) err(0, `${l} needs three takeaways`);
    if (Object.keys(words[l].notes).join() !== Object.keys(words.en.notes).join()) err(0, `${l} has other notes than en`);
  }
  if (errors.length) return errors;

  /** All languages at once: filled in, the same moves and squares in each, no other language left in, every move legal. */
  const checkText = (step, name, get, seen) => {
    const all = LOCALES.map((l) => [l, get(words[l])]);
    for (const [l, text] of all) {
      if (typeof text !== "string" || !text.trim()) { err(step, `${name} is empty in ${l}`); return; }
      if (/\p{Script=Cyrillic}/u.test(text) !== (l === "ru")) err(step, `${name} in ${l} is in another language`);
      if (l !== "en" && text === all[0][1]) err(step, `${name} in ${l} is the English text`);
      if (sans(text) !== sans(all[0][1])) err(step, `${name} in ${l} quotes other moves: ${sans(text)} / en ${sans(all[0][1])}`);
      if (squares(text) !== squares(all[0][1])) err(step, `${name} in ${l} names other squares: ${squares(text)} / en ${squares(all[0][1])}`);
    }
    for (const run of quoted(all[0][1])) {
      const from = run[0].ply;
      if (run.some((m, i) => m.ply !== undefined && from !== undefined && m.ply !== from + i)) { err(step, `${name}: move numbers in ${run.map((m) => m.san).join(" ")}`); continue; }
      const near = seen.filter((p) => from === undefined || p.ply === from);
      const hit = near.map((p) => ({ p, fens: play(p.fen, run.map((m) => m.san)) ?? (from === undefined && run.length === 1 ? play(passed(p.fen), [run[0].san]) : null) })).find((x) => x.fens);
      if (!hit) err(step, `${name}: ${run.map((m) => m.san).join(" ")} is not legal here`);
      else if (from !== undefined) hit.fens.forEach((fen, i) => seen.push({ ply: from + i + 1, fen }));
    }
  };

  let prev = 0, tasks = 0;
  for (const [i, s] of steps.entries()) {
    const no = i + 1;
    if (!CHAPTERS.includes(s.ch) || (i && CHAPTERS.indexOf(s.ch) < CHAPTERS.indexOf(steps[i - 1].ch))) err(no, `chapter ${s.ch}`);
    if (!(s.to > prev && s.to <= n)) { err(no, `goes to ply ${s.to} from ${prev}`); return errors; }
    if ((s.marks ?? []).some((m) => !/^([a-h][1-8]){1,2}$/.test(m))) err(no, `marks ${s.marks}`);
    const seen = [];
    for (let p = prev; p <= s.to; p++) seen.push({ ply: p, fen: at[p] });
    for (const line of s.lines ?? []) {
      const fens = play(at[line.at], line.moves);
      if (!line.moves.length || !fens) err(no, `line ${line.moves.join(" ")} is not legal`);
      else fens.forEach((fen, k) => seen.push({ ply: line.at + k + 1, fen }));
      for (let p = line.at; p < prev; p++) seen.push({ ply: p, fen: at[p] });
    }
    if (!s.task) checkText(no, "text", (w) => w.steps[i], seen);
    else {
      tasks++;
      const start = s.to - 1, { hint, tries } = s.task;
      if (start % 2 !== yours) err(no, "asks for the loser's move");
      if (!hint.length || hint.some((q) => !SQUARE.test(q))) err(no, `hint squares ${hint}`);
      for (const l of LOCALES) if (words[l].steps[i].tries?.length !== tries.length) { err(no, `${l} answers ${words[l].steps[i].tries?.length} tries of ${tries.length}`); return errors; }
      const before = seen.filter((p) => p.ply <= start && p.ply >= prev && p.fen === at[p.ply]);
      checkText(no, "question", (w) => w.steps[i].ask, [...before]);
      checkText(no, "hint", (w) => w.steps[i].hint, [...before]);
      checkText(no, "answer", (w) => w.steps[i].right, seen);
      tries.forEach((x, k) => {
        const fens = play(at[start], [x.move, ...x.line]);
        if (!fens || x.move === game.moves[start]) return err(no, `try ${x.move} ${x.line.join(" ")} is not legal or is the answer`);
        checkText(no, `try ${x.move}`, (w) => w.steps[i].tries[k], [...before, ...fens.map((fen, j) => ({ ply: start + j + 1, fen }))]);
        for (const l of LOCALES) if (quoted(words[l].steps[i].tries[k]).some((run) => run.some((m, j) => m.san === game.moves[start] && (run[0].ply ?? start) + j === start))) err(no, `try ${x.move} gives the answer away in ${l}`);
      });
    }
    prev = s.to;
  }
  if (prev !== n) err(steps.length, `stops at ply ${prev} of ${n}`);
  if (tasks < 4 || tasks > 7) err(0, `${tasks} moves to find, not 4 to 7`);
  const whole = at.map((fen, ply) => ({ ply, fen }));
  [0, 1, 2].forEach((k) => checkText(0, `takeaway ${k + 1}`, (w) => w.takeaways[k], [...whole]));
  const notes = Object.keys(words.en.notes);
  if (notes.length < 3) err(0, `only ${notes.length} notes, need 3`);
  for (const ply of notes) {
    if (!(Number(ply) > 10 && Number(ply) <= n && (Number(ply) - 1) % 2 === yours)) err(0, `note on ply ${ply}, which nobody guesses`);
    else checkText(0, `note ${ply}`, (w) => w.notes[ply], whole.slice(Number(ply) - 1));
  }
  return errors;
}

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

/** Every lesson file in `dir` against the classics; a game with no lesson is an error. */
export function checkLessons(classics, dir) {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  const known = classics.games.flatMap((g) => [`${g.id}.json`, ...LOCALES.map((l) => `${g.id}.${l}.json`)]);
  return [
    ...files.filter((f) => !known.includes(f)).map((f) => `lessons/${f}: no such game or language`),
    ...classics.games.flatMap((g) => {
      if (!files.includes(`${g.id}.json`)) return [`${g.id} lesson: missing`];
      const words = Object.fromEntries(LOCALES.map((l) => [l, files.includes(`${g.id}.${l}.json`) ? read(join(dir, `${g.id}.${l}.json`)) : undefined]));
      return checkLesson(g, read(join(dir, `${g.id}.json`)).steps, words);
    }),
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const classics = read(process.argv[2]);
  const errors = check(classics);
  if (!errors.length) errors.push(...checkLessons(classics, join(dirname(process.argv[2]), "lessons")));
  for (const e of errors) console.error(e);
  if (errors.length) process.exit(1);
  console.log("classics and lessons ok");
}
