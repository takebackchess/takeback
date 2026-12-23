# Positional tags (U3, first cut)

A quiet middlegame error with no tactic got no tag, so it never reached leaks, the plan, the ledger or the coach
page. Four positional tags name the clearest of them. Everything comes from what `detectTags` already gets: the FEN
before the move, the played move, the engine's best move and line, the opponent's best reply line after the played
move, the win chances and the move's class. Mobility is counted with chess.js (legal moves of one piece, with its
side to move).

## When a positional tag may fire

All four need every one of these, so a positional tag never stands in for a tactic:

- the move is an error at the player's level (`TAGGED` or `TAGGED_STRONG`) and not the best move;
- the position is a middlegame (`phaseOf`);
- no tactical tag was missed on the move (fork, pin, hung piece, allowed tactic and the rest);
- the best line wins no material (under one pawn, `TACTIC_CP` 80 cp, over 6 plies) and doesn't mate, and the played
  move's reply line doesn't win a pawn or mate against the mover (round 6, V2: the gate was two pawns, so a
  pawn-sized shot counted as quiet).

An error misses at most one positional tag, the first in `POSITIONAL` order whose signal fires: `wrong_trade`,
`pawn_break`, `passive_piece`, `allowed_counterplay` (most specific first). A "chance" (the rate's denominator) stays
per tag, on every middlegame move where its own signal shows; a lower tag available on an error a higher one took
counts as a chance not missed, which can only lower its rate.

**Provisional.** These are heuristics: they stay labelled provisional and out of targets, seasons and snapshot leaks
until a hand-checked sample (about 20 tagged positions per tag) shows about 70% precision.

## The tags

| Tag | Detects | From | False-positive risks | Why it is safe to show |
| --- | --- | --- | --- | --- |
| `wrong_trade` | The played move trades pieces (captures a knight, bishop, rook or queen and the reply takes back on that square) or allows a trade (the reply captures one and the line takes back) while the best move captures nothing; or the best move was the trade and the played move captured nothing. | played, replyPv[0..1], best, bestPv[0..1] | The trade itself may be fine and the loss elsewhere (the engine's preference for a different quiet move). Limited: only equal trades (values within one pawn), only when the best move takes no part in the exchange. | It names a decision the player actually made on the board (to trade or not), and the engine scored the other choice 10%+ better. |
| `pawn_break` | The best move is a pawn push that attacks an enemy pawn and the played move is no break; or the played move is such a break, the best move isn't, and it lost 10%+ (premature break). | best, played, FEN | A push that attacks a pawn as a side effect (not the plan). Limited to pushes, not captures, and to pawns that end up attacking an enemy pawn. | The break is a concrete move on the board the player can find in the review; the engine preferred or rejected exactly that. |
| `allowed_counterplay` | The opponent's best reply is a pawn break, a knight jump to an outpost (enemy half, guarded by a pawn, no enemy pawn can chase it), or a rook or queen onto an open file; it is not what the opponent plays after the best move; and that same reply, played after the best move, is illegal or no longer counterplay, so the best move is what stopped it. A chance only where either line's reply is counterplay. (A mobility clause caught routine development and was dropped.) | replyPv[0], bestPv[0..1], FEN after the played move | The loss may come from somewhere else in the reply line. After the best move the reply may still be legal and shaped like counterplay yet bad for a tactical reason: then nothing is tagged (a miss, not a false alarm). | It shows the opponent's move on the board; "your move let them do this" is checkable in the review line. |
| `passive_piece` | The best move is a quiet move (no capture, no check) of a knight, bishop, rook or queen that at least doubles that piece's legal moves (and adds 4+); the played move was a quiet move of another piece or pawn that does not. | best, played, FEN before and after | Mobility is a rough proxy; a piece with more squares is not always better placed. The thresholds are high so only a clear rerouting counts. | The best move and the piece's new scope are visible on the board; it never claims more than "this piece had a better square". |

## Errors with no pattern

An error with no tactical or positional tag (only situational ones such as defence or time trouble, or none) is a
judgement error. It is not a tag: the profile shows the share of errors with no pattern, and the patterns page has a
row with the games that had one. It is never targeted or trained.

## Training

All four train in the positional exercises drill (`/puzzles/positional`): first the errors that missed a positional
tag, then quiet best moves from your own games, graded by the win chance lost. An attempt records its position's tag
(`AttemptRow.tag`) and counts as work for that tag only; untagged positions (and attempts saved before the tag was
kept) are general practice. Compare (played against best) has no grading by idea and overlaps it.

## Old games

`GameRow.tagsVersion` records the tag set a game was tagged with. `retagGames` re-tags a done game when its error
definition or its tag version is behind, from the stored analysis, so existing games get the new tags without the
engine.
