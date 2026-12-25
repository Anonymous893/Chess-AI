/** Compares search speed with the original engine on the same positions. Run with `npm run bench`. */
import { Engine } from '../src/engine/search';
import legacy from './legacy/engine.cjs';

const POSITIONS = [
  ['Opening', 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 0 3'],
  ['Middlegame', 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R1BQ1RK1 b - - 0 9'],
  ['Endgame', '8/pp3pk1/2p3p1/3r3p/7P/1P3PP1/P3R1K1/8 b - - 0 32'],
] as const;

const table = POSITIONS.map(([name, fen]) => {
  const start = performance.now();
  const old = legacy.pick(fen, 4);
  const oldMs = performance.now() - start;
  const same = new Engine().search(fen, [], { maxDepth: 4, maxTimeMs: 60_000 });
  const second = new Engine().search(fen, [], { maxDepth: 60, maxTimeMs: 1000 });
  return {
    position: name,
    'old depth 4 (ms)': Math.round(oldMs),
    'new depth 4 (ms)': Math.round(same.timeMs),
    'old positions/s': Math.round((old.nodes / oldMs) * 1000),
    'new positions/s': Math.round((second.nodes / second.timeMs) * 1000),
    'new depth in 1 s': second.depth,
  };
});
console.table(table);
