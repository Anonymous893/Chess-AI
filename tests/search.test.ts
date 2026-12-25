import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { BOOK_LINES, bookMove } from '../src/engine/book';
import { Engine } from '../src/engine/search';

const start = new Chess().fen();
const best = (fen: string, maxDepth: number, moves: string[] = []) =>
  new Engine().search(fen, moves, { maxDepth, maxTimeMs: 30_000 });

describe('bugs in the original version', () => {
  // The old engine flipped its evaluation at even depths, so it left the queen and played Ng8 or Ba3.
  it.each([1, 2, 3, 4, 5])('takes a free queen at depth %i', (depth) => {
    const { move, score } = best('rnbqkb1r/pppp1ppp/4pn2/3Q4/8/4P3/PPPP1PPP/RNB1KBNR b KQkq - 0 3', depth);
    expect(['f6d5', 'e6d5']).toContain(move);
    expect(score).toBeLessThan(-500);
  });

  it('still moves when every move loses to a forced mate', () => {
    expect(best('k7/8/1K6/8/8/8/8/7R b - - 0 1', 4)).toMatchObject({ move: 'a8b8', mateIn: 1 });
  });

  it('returns no move, without crashing, when it is already checkmated', () => {
    expect(best('R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', 3).move).toBeNull();
  });
});

describe('search', () => {
  it.each([
    ['back rank mate in 1', '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 2, 'a1a8', 1],
    ['mate in 1 as Black', 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', 2, 'a8a1', -1],
    ['mate in 2', 'kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1', 5, 'a1a6', 2],
  ])('finds %s', (_name, fen, depth, move, mateIn) => {
    expect(best(fen, depth)).toMatchObject({ move, mateIn });
  });

  it('treats stalemate as a draw instead of a win', () => {
    // Qc7 would stalemate. A queen up, White must find something better.
    const { move, score } = best('k7/8/8/8/8/8/2Q5/4K3 w - - 0 1', 4);
    const game = new Chess('k7/8/8/8/8/8/2Q5/4K3 w - - 0 1');
    game.move(move!);
    expect(game.isStalemate()).toBe(false);
    expect(score).toBeGreaterThan(500);
  });

  it('scores a third repetition as a draw', () => {
    // White is a queen down. Shuffling back to a position seen twice already saves the game.
    const fen = 'q5k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    expect(best(fen, 1).score).toBeGreaterThan(-100); // the rook simply takes the queen
    const shuffle = ['g1f1', 'g8f8', 'f1g1', 'f8g8', 'g1f1', 'g8f8', 'f1g1'];
    const queenDown = '6k1/5ppp/8/8/8/q7/5PPP/6K1 w - - 0 1';
    expect(best(queenDown, 3, shuffle).score).toBeLessThan(-500); // Black to move declines the draw
    expect(best(queenDown, 3, shuffle).move).not.toBe('f8g8');
  });

  it('wins king and rook against king', () => {
    const engine = new Engine();
    const fen = '8/8/8/3k4/8/8/8/R3K3 w - - 0 1';
    const game = new Chess(fen);
    const moves: string[] = [];
    while (!game.isGameOver()) {
      const { move } = engine.search(fen, moves, { maxDepth: 9, maxTimeMs: 30_000 });
      game.move(move!);
      moves.push(move!);
    }
    expect(game.isCheckmate()).toBe(true);
  });

  it('stops close to its time limit', () => {
    const { timeMs, move } = new Engine().search(start, [], { maxDepth: 60, maxTimeMs: 300 });
    expect(move).not.toBeNull();
    expect(timeMs).toBeLessThan(450);
  });

  it('only plays legal moves at the easiest level', () => {
    const game = new Chess();
    const engine = new Engine();
    const moves: string[] = [];
    for (let i = 0; i < 80 && !game.isGameOver(); i++) {
      const { move } = engine.search(start, moves, { maxDepth: 1, maxTimeMs: 1000, randomness: 120 });
      game.move(move!); // throws if illegal
      moves.push(move!);
    }
  });
});

describe('opening book', () => {
  it('contains only legal lines', () => {
    for (const line of BOOK_LINES) {
      const game = new Chess();
      for (const move of line) expect(() => game.move(move), line.join(' ')).not.toThrow();
    }
  });

  it('replies from the book, then gives up once out of it', () => {
    expect(['e7e5', 'c7c5', 'e7e6', 'c7c6', 'd7d5']).toContain(bookMove(['e2e4']));
    expect(bookMove(['a2a3'])).toBeNull();
  });
});
