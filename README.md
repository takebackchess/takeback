# Takeback

Chess training from your own games. Import your games from Lichess, Chess.com or a PGN file; Stockfish finds the moves where each game turned, in your browser; you get those positions back until you find the move.

No account is needed. Games and progress stay in your browser. Signing in with Lichess is optional and adds sync between devices.

Interface languages: English, Russian, German, Spanish.

## Run it

Needs Node.js 24.

```
npm install
npm run dev
```

Then open http://localhost:3000. `npm install` also copies the Stockfish engine into `public/engine`.

| Command | What it does |
|---|---|
| `npm run build` then `npm start` | production build |
| `npm test` | unit tests |
| `npm run lint` | lint |
| `npx playwright install chromium`, then `npm run test:e2e` | browser tests |

Everything works without configuration except Lichess sign-in, sync, share links and in-app feedback. Those need a Redis store with a REST interface (Upstash): set `KV_REST_API_URL` and `KV_REST_API_TOKEN`. `AUTH_SECRET` sets the key for the sign-in cookie; without it, the key comes from the store's token.

## Licences

Takeback is free software under the [GPL-3.0-or-later](LICENSE).

- [Stockfish](https://stockfishchess.org), in the browser build [stockfish.js](https://github.com/nmrugg/stockfish.js) (npm package `stockfish`, unmodified): GPL-3.0
- [chessground](https://github.com/lichess-org/chessground), the board: GPL-3.0-or-later
- The cburnett piece set by Colin M.L. Burnett: GPL-2.0-or-later
- Puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles): CC0

Takeback is not affiliated with Lichess or Chess.com.
