// The wall's grid: how many boards stand in a row, and how many columns the title card takes beside the first two rows
// (0: it stands above them). For each window width a few grids that suit it, the largest boards first.
const STEPS: { from: number /* px */; grids: [cols: number, card: number][] }[] = [
  { from: 0, grids: [[2, 0]] },
  { from: 480, grids: [[3, 0], [2, 0]] },
  { from: 768, grids: [[3, 0], [4, 0]] },
  { from: 1024, grids: [[4, 2], [5, 3]] },
  { from: 1280, grids: [[5, 2], [6, 3]] },
  { from: 1760, grids: [[5, 2], [6, 2], [6, 3], [7, 3]] },
];

/** Which of them a window `px` wide takes: it changes only there, so resizing draws the boards again only there. */
export const wallStep = (px: number) => STEPS.findLastIndex((s) => px >= s.from);

/** The grid that leaves the last row fullest with `n` boards, and the places it leaves empty. */
export function wallLayout(n: number, step: number): { cols: number; card: number; empty: number } {
  return STEPS[step].grids.map(([cols, card]) => {
    const beside = card && 2 * (cols - card);
    return { cols, card, empty: n < beside ? beside - n : (cols - ((n - beside) % cols)) % cols };
  }).reduce((a, b) => (b.empty < a.empty ? b : a));
}
