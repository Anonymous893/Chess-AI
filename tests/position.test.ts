import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { evaluate } from '../src/engine/evaluate';
import { moveToUci, Position } from '../src/engine/position';

function perft(pos: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = new Int32Array(256);
  const count = pos.generate(moves);
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (!pos.make(moves[i])) continue;
    total += perft(pos, depth - 1);
    pos.undo();
  }
  return total;
}

describe('move generation', () => {
  // Published node counts: https://www.chessprogramming.org/Perft_Results
  it.each([
    ['starting position', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 4, 197_281],
    ['castling and pins', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97_862],
    ['en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 5, 674_624],
    ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 4, 422_333],
    ['promotion with check', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 4, 2_103_487],
  ])('counts every line from the %s', (_name, fen, depth, expected) => {
    expect(perft(new Position(fen), depth)).toBe(expected);
  });

  it('agrees with chess.js through 40 random games, and undo restores everything', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let game = 0; game < 40; game++) {
      const reference = new Chess();
      const pos = new Position();
      for (let ply = 0; ply < 120 && !reference.isGameOver(); ply++) {
        const expected = reference.moves({ verbose: true }).map((m) => m.lan).sort();
        const before = [pos.hashLo, pos.hashHi, pos.mg, pos.eg, pos.phase, pos.board.join()];
        expect(pos.legalMoves().map(moveToUci).sort()).toEqual(expected);
        expect([pos.hashLo, pos.hashHi, pos.mg, pos.eg, pos.phase, pos.board.join()]).toEqual(before);
        const move = expected[Math.floor(random() * expected.length)];
        reference.move(move);
        pos.makeUci(move);
        // The incrementally updated state must equal one built from scratch.
        const fresh = new Position(reference.fen());
        // chess.js omits the en passant square when the capturing pawn is pinned; the engine keeps it.
        if (pos.epSquare !== fresh.epSquare) continue;
        expect([pos.hashLo, pos.hashHi, pos.mg, pos.eg, pos.phase])
          .toEqual([fresh.hashLo, fresh.hashHi, fresh.mg, fresh.eg, fresh.phase]);
      }
    }
  });
});

describe('evaluation', () => {
  it.each([
    'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'r4rk1/1pp2ppp/p1n5/3P4/8/2N1B3/PP3PPP/R4RK1 w - - 0 1',
  ])('scores a position the same with the colours swapped: %s', (fen) => {
    const [placement, , castling] = fen.split(' ');
    const swap = (s: string) => s.replace(/[a-z]/gi, (c) => (c < 'a' ? c.toLowerCase() : c.toUpperCase()));
    const mirrored = `${swap(placement).split('/').reverse().join('/')} b ${swap(castling)} - 0 1`;
    expect(evaluate(new Position(mirrored))).toBe(evaluate(new Position(fen)));
  });
});
