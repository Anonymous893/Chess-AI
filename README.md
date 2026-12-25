# Chess AI

A browser-based chess app powered by a custom TypeScript engine and upgraded from a slower first version. Search runs inside a Web Worker with no backend server, keeping the interface responsive while the engine evaluates positions and displays live depth, speed, and principal variation data.

![A game in progress](docs/screenshot.png)

## Run it

Needs Node 22 or newer.

```bash
npm install
npm start          # opens the game with live reload
npm test           # engine tests
npm run build      # static site in dist/, ready for any static host
```

## Features

- Five levels, from one that slips up to one that thinks for three seconds a move
- Play as White or Black, by dragging, clicking or keyboard
- Hints, take back, choice of promotion piece, move history you can step through, PGN copy
- Evaluation bar and a live view of the engine's depth, speed and expected line
- The game is saved in the browser and can be continued later

## Technologies Used
- TypeScript, React, Vite
- Vitest, Node 22+
- Web Worker

## How the engine works

| File | What it does |
| --- | --- |
| `src/engine/position.ts` | 0x88 board, move generation, make/undo with Zobrist hashing |
| `src/engine/evaluate.ts` | Tapered evaluation: material, piece-square tables, pawn structure, rooks, bishop pair |
| `src/engine/search.ts` | Iterative deepening, principal variation search with alpha-beta, transposition table, quiescence search, null-move pruning, late move reductions, killer and history move ordering |
| `src/engine/book.ts` | Small opening book for variety |
| `src/engine/worker.ts` | Runs the search off the main thread |

The interface is React. It uses chess.js for the rules of the game on screen, and the tests check the engine's own move generator against it and against published perft counts.

## Compared with the first version

`bench/legacy` holds the original search, so these can be repeated. Numbers are from one cloud machine and will differ on yours.

| Position | Original, depth 4 | Now, depth 4 | Depth now reached in 1 s |
| --- | --- | --- | --- |
| Opening | 9,239 ms | 36 ms | 11 |
| Middlegame | 12,544 ms | 9 ms | 10 |
| Endgame | 1,874 ms | 10 ms | 13 |

The new search skips moves that cannot matter, so equal depth does not mean equal work.

| Match | Won | Drawn | Lost |
| --- | --- | --- | --- |
| 50 ms a move against the original at depth 2 | 20 | 0 | 0 |
| 100 ms a move against the original at depth 3 | 9 | 1 | 0 |

```bash
npm run bench
npm run match -- 3 100 5   # original's depth, new engine's ms per move, openings (two games each)
```

## Credits

Chess pieces by Colin M.L. Burnett (cburnett), used under the BSD license. Piece-square tables are PeSTO's, from the Chess Programming Wiki.
