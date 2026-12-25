/**
 * Plays the engine against the original one: every opening twice, once with each colour.
 * Usage: npm run match -- [original's depth] [new engine's ms per move] [number of openings]
 */
import { Chess } from 'chess.js';
import { BOOK_LINES } from '../src/engine/book';
import { Engine } from '../src/engine/search';
import { squareName } from '../src/engine/position';
import legacy from './legacy/engine.cjs';

const [depth = 3, ms = 100, openings = 10] = process.argv.slice(2).map(Number);
const result = { wins: 0, draws: 0, losses: 0 };

for (let i = 0; i < openings; i++) {
  for (const newSide of ['w', 'b']) {
    const engine = new Engine();
    const game = new Chess();
    const start = game.fen();
    const moves = BOOK_LINES[(i * 7) % BOOK_LINES.length].slice(0, 6);
    for (const move of moves) game.move(move);
    while (!game.isGameOver() && moves.length < 300) {
      let move: string;
      if (game.turn() === newSide) {
        move = engine.search(start, moves, { maxDepth: 60, maxTimeMs: ms }).move!;
      } else {
        // The original returns null when every move is mated, so give it any legal move there.
        const pick = legacy.pick(game.fen(), depth).move;
        move = pick ? squareName(pick.from) + squareName(pick.to) + (pick.promotion ?? '') : game.moves({ verbose: true })[0].lan;
      }
      moves.push(game.move(move).lan);
    }
    if (!game.isCheckmate()) result.draws++;
    else if (game.turn() === newSide) result.losses++;
    else result.wins++;
  }
}
console.log(`New engine (${ms} ms per move) against the original (depth ${depth}):`, result);
