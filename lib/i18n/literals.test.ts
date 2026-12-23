import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { sourceFiles } from './sources';

// Attributes people read or hear; their string literals must come from the messages too.
const TEXT_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label', 'hint']);
// Text that stays as is in every language: the brand mark, product names, chess notation, symbols.
const ALLOW = new Set(['Takeback', 'Lichess', 'Chess.com', 'takebackchess.com', 'Stockfish', 'FEN']);
const SAN = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?$/;

/** JSX text and text-attribute string literals containing a letter, as "line: text". */
export function literals(src: string, file = 'x.tsx'): string[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  const add = (node: ts.Node, text: string) => {
    const s = text.replace(/&\w+;/g, ' ').replace(/\s+/g, ' ').trim();
    if (/\p{L}/u.test(s) && !ALLOW.has(s) && !SAN.test(s)) out.push(`${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${s}`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) add(node, node.text);
    else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText()) && node.initializer) {
      const init = node.initializer;
      if (ts.isStringLiteral(init)) add(init, init.text);
      else if (ts.isJsxExpression(init) && init.expression && ts.isStringLiteral(init.expression)) add(init, init.expression.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

describe('literals', () => {
  it('finds JSX text and text attributes, not notation or code', () => {
    expect(literals(`const a = <p title="Hi" className="x">Hello {n} <b>e4</b> <i>Takeback</i> 1-0&nbsp;</p>;`)).toEqual(['1: Hi', '1: Hello']);
  });
  it('app/ and components/ have no untranslated JSX text', () => {
    // global-error.tsx stands in for a failed root layout, messages and all: plain English there
    const bad = sourceFiles().filter((f) => f.endsWith('.tsx') && f !== 'app/global-error.tsx').flatMap((f) => literals(readFileSync(f, 'utf8'), f).map((l) => `${f}:${l}`));
    expect(bad).toEqual([]);
  });
});
