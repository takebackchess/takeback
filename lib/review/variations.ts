/** A saved line: moves played from the game position after ply `from`. */
export type VarLine = { id: string; from: number; moves: { san: string; uci: string }[] };

/** One move in the tree of your lines that branch after the same game ply; shared first moves are merged. */
export type VarNode = { san: string; uci: string; ply: number; depth: number; ids: string[]; children: VarNode[] };

/** The lines that start from game ply `from`, merged into a tree in the order they were made. */
export function variationTree(lines: VarLine[], from: number): VarNode[] {
  const roots: VarNode[] = [];
  for (const l of lines) {
    if (l.from !== from) continue;
    let level = roots;
    l.moves.forEach((m, i) => {
      let node = level.find((n) => n.uci === m.uci);
      if (!node) { node = { san: m.san, uci: m.uci, ply: from + i + 1, depth: i + 1, ids: [], children: [] }; level.push(node); }
      node.ids.push(l.id);
      level = node.children;
    });
  }
  return roots;
}
