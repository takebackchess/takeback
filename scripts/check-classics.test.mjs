import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOCALES, check, checkLesson, checkLessons, quoted } from "./check-classics.mjs";

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));

describe("check-classics", () => {
  it("passes on the committed classics", () => {
    expect(check(load("../public/masters/classics.json"))).toEqual([]);
  });
  it("fails with game id and ply on an illegal move", () => {
    expect(check(load("./fixtures/classics-illegal.json"))).toEqual(["opera ply 5: illegal move Bb4"]);
  });
  it("fails when the result does not match the mate", () => {
    const json = load("../public/masters/classics.json");
    json.games[0].result = "0-1";
    expect(check(json)).toEqual(["opera ply 33: result 0-1 does not match the final position"]);
  });
});

describe("the game lessons", () => {
  const classics = load("../public/masters/classics.json");
  const opera = () => [
    classics.games[0],
    load("../public/masters/lessons/opera.json").steps,
    Object.fromEntries(LOCALES.map((l) => [l, load(`../public/masters/lessons/opera.${l}.json`)])),
  ];

  it("replays every lesson, its lines and the moves its words quote, in all four languages", () => {
    expect(checkLessons(classics, fileURLToPath(new URL("../public/masters/lessons", import.meta.url)))).toEqual([]);
  });
  it("reads numbered and bare moves, not the names of squares", () => {
    expect(quoted("After 12... Qb4+ 13. Qxb4 the pawn on f7 falls, Nf3 too.")).toEqual([[{ san: "Qb4+", ply: 23 }, { san: "Qxb4", ply: 24 }], [{ san: "Nf3" }]]);
  });
  it("finds an illegal line, a move that can't be played, a missing translation and a hint off the board", () => {
    const [game, steps, words] = opera();
    steps[1].lines[0].moves[1] = "Qxd7+";
    words.en.steps[0] = "Now 3. Bb5 is best.";
    words.de.takeaways[0] = "";
    steps[3].task.hint = ["i9"];
    const found = checkLesson(game, steps, words).join("\n");
    expect(found).toContain("step 2: line dxe5 Qxd7+ Kxd8 Nxe5 is not legal");
    expect(found).toContain("step 1: text in ru quotes other moves");
    expect(found).toContain("step 1: text: Bb5 is not legal here");
    expect(found).toContain("takeaway 1 is empty in de");
    expect(found).toContain("step 4: hint squares i9");
  });
});
