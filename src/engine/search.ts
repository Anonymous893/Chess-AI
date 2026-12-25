import { evaluate } from './evaluate';
import {
  isEnPassant, KING, type Move, moveFrom, movePromotion, moveTo, moveToUci, PAWN, Position, QUEEN,
} from './position';
import { MG_VALUE } from './tables';

export const MATE = 30_000;
const MATE_ZONE = MATE - 500;
const INFINITY = 32_000;
const MAX_PLY = 96;

export interface SearchOptions {
  maxDepth: number;
  maxTimeMs: number;
  /**
   * Plays a random move from those within this many centipawns of the best one.
   * Makes the easy levels fallible and varied. 0 always plays the best move.
   */
  randomness?: number;
  random?: () => number;
  onProgress?: (info: SearchInfo) => void;
}

export interface SearchInfo {
  /** Best move in UCI form such as `e2e4`, or null if the game is already over. */
  move: string | null;
  /** Centipawns, positive when White is better. */
  score: number;
  /** Moves until mate, signed the same way as `score`, or null if no mate was found. */
  mateIn: number | null;
  depth: number;
  nodes: number;
  timeMs: number;
  /** The line the engine expects, in UCI form. */
  line: string[];
}

class OutOfTime extends Error {}

// Transposition table: what the search already learned about a position, keyed by its hash.
const TT_BITS = 20;
const TT_MASK = (1 << TT_BITS) - 1;
const EXACT = 1, LOWER = 2, UPPER = 3;

export class Engine {
  private readonly ttKey = new Int32Array(1 << TT_BITS);
  private readonly ttMove = new Int32Array(1 << TT_BITS);
  private readonly ttScore = new Int16Array(1 << TT_BITS);
  private readonly ttDepth = new Int8Array(1 << TT_BITS);
  private readonly ttBound = new Uint8Array(1 << TT_BITS);

  // One move list per ply, so that searching allocates nothing.
  private readonly moves = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
  private readonly orders = Array.from({ length: MAX_PLY + 1 }, () => new Int32Array(256));
  private readonly killers = new Int32Array((MAX_PLY + 1) * 2);
  private readonly history = new Int32Array(16 << 7);

  private pos = new Position();
  private rootPly = 0;
  private nodes = 0;
  private deadline = 0;
  private canStop = false;

  /** Finds a move for the position reached by playing `playedMoves` from `fen`. */
  search(fen: string, playedMoves: string[], options: SearchOptions): SearchInfo {
    const start = performance.now();
    const pos = (this.pos = new Position(fen));
    for (const move of playedMoves) pos.makeUci(move);
    this.rootPly = pos.ply;
    this.nodes = 0;
    this.deadline = start + options.maxTimeMs;
    this.killers.fill(0);
    this.history.fill(0);

    const rootMoves = pos.legalMoves();
    const sign = pos.side ? -1 : 1;
    const report = (move: Move, score: number, depth: number): SearchInfo => ({
      move: move ? moveToUci(move) : null,
      score: sign * score,
      mateIn: Math.abs(score) > MATE_ZONE
        ? sign * Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2)
        : null,
      depth,
      nodes: this.nodes,
      timeMs: performance.now() - start,
      line: move ? this.principalVariation(move, depth) : [],
    });
    if (rootMoves.length === 0) return report(0, pos.inCheck() ? -MATE : 0, 0);

    if (options.randomness) return this.searchFallibly(rootMoves, options, report);

    // Iterative deepening: each pass is cheap next to the following one and orders its moves.
    let best = report(rootMoves[0], evaluate(pos), 0);
    for (let depth = 1; depth <= Math.min(options.maxDepth, MAX_PLY - 32); depth++) {
      this.canStop = depth > 1;
      try {
        const { move, score } = this.searchRoot(rootMoves, depth);
        best = report(move, score, depth);
      } catch (error) {
        if (!(error instanceof OutOfTime)) throw error;
        while (pos.ply > this.rootPly) pos.undo();
        best = { ...best, nodes: this.nodes, timeMs: performance.now() - start };
        break;
      }
      options.onProgress?.(best);
      if (Math.abs(best.score) > MATE_ZONE && MATE - Math.abs(best.score) <= depth) break;
      // The next pass takes several times longer, so do not start one that cannot finish.
      if (performance.now() - start > options.maxTimeMs * 0.55) break;
    }
    return best;
  }

  private searchRoot(rootMoves: Move[], depth: number): { move: Move; score: number } {
    const { pos } = this;
    let alpha = -INFINITY, bestIndex = 0;
    for (let i = 0; i < rootMoves.length; i++) {
      pos.make(rootMoves[i]);
      let score = i === 0 ? 0 : -this.negamax(depth - 1, -alpha - 1, -alpha, 1, true);
      if (i === 0 || score > alpha) score = -this.negamax(depth - 1, -INFINITY, -alpha, 1, true);
      pos.undo();
      if (score > alpha) {
        alpha = score;
        bestIndex = i;
      }
    }
    // The best move goes first in the next pass.
    const [move] = rootMoves.splice(bestIndex, 1);
    rootMoves.unshift(move);
    return { move, score: alpha };
  }

  private searchFallibly(
    rootMoves: Move[], options: SearchOptions, report: (m: Move, s: number, d: number) => SearchInfo,
  ): SearchInfo {
    const { pos } = this;
    this.canStop = false;
    const scored = rootMoves.map((move) => {
      pos.make(move);
      const score = -this.negamax(options.maxDepth - 1, -INFINITY, INFINITY, 1, true);
      pos.undo();
      return { move, score };
    });
    const top = Math.max(...scored.map((s) => s.score));
    // Never pass up a mate, and never choose to be mated if it can be helped.
    const margin = Math.abs(top) > MATE_ZONE ? 0 : options.randomness!;
    const candidates = scored.filter((s) => s.score >= top - margin);
    const pick = candidates[Math.floor((options.random ?? Math.random)() * candidates.length)];
    return report(pick.move, pick.score, options.maxDepth);
  }

  /** Score of the current position for the side to move, assuming best play from both. */
  private negamax(depth: number, alpha: number, beta: number, ply: number, allowNull: boolean): number {
    const { pos } = this;
    this.countNode();

    const inCheck = pos.inCheck();
    if (pos.isRepetition(this.rootPly) || pos.isInsufficientMaterial()) return 0;
    if (pos.halfmoves >= 100 && (!inCheck || pos.legalMoves().length > 0)) return 0;

    // A shorter mate was already found elsewhere, so nothing here can matter.
    alpha = Math.max(alpha, -MATE + ply);
    beta = Math.min(beta, MATE - ply - 1);
    if (alpha >= beta) return alpha;

    if (ply >= MAX_PLY - 1) return evaluate(pos);
    if (inCheck) depth++;
    if (depth <= 0) return this.quiescence(alpha, beta, ply);

    const slot = pos.hashLo & TT_MASK;
    let ttMove = 0;
    if (this.ttBound[slot] && this.ttKey[slot] === pos.hashHi) {
      ttMove = this.ttMove[slot];
      if (this.ttDepth[slot] >= depth) {
        const score = fromTable(this.ttScore[slot], ply);
        const bound = this.ttBound[slot];
        if (bound === EXACT || (bound === LOWER && score >= beta) || (bound === UPPER && score <= alpha)) {
          return score;
        }
      }
    }

    const zeroWindow = beta - alpha === 1;
    if (zeroWindow && !inCheck && Math.abs(beta) < MATE_ZONE) {
      const staticScore = evaluate(pos);
      // So far ahead that a shallow search will not bring the score below beta.
      if (depth <= 3 && staticScore - 90 * depth >= beta) return staticScore;
      // Null move: if passing the turn still beats beta, a real move will too.
      if (allowNull && depth >= 3 && staticScore >= beta && pos.hasPieces()) {
        pos.makeNull();
        const score = -this.negamax(depth - 3 - (depth >> 2), -beta, -beta + 1, ply + 1, false);
        pos.undo();
        if (score >= beta) return score > MATE_ZONE ? beta : score;
      }
    }

    const moves = this.moves[ply];
    const count = pos.generate(moves);
    this.orderMoves(ply, count, ttMove);

    const originalAlpha = alpha;
    let best = -INFINITY, bestMove = 0, legal = 0;
    for (let i = 0; i < count; i++) {
      const move = this.pickNext(ply, i, count);
      const quiet = !pos.board[moveTo(move)] && !movePromotion(move) && !isEnPassant(move);
      const mover = pos.board[moveFrom(move)];
      if (!pos.make(move)) continue;
      legal++;

      let score: number;
      if (legal === 1) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        // Later moves are unlikely to be best: look at them shallower, and again if they surprise.
        let reduction = 0;
        if (depth >= 3 && legal > 3 && quiet && !inCheck) {
          reduction = 1 + (legal > 8 ? 1 : 0) + (depth > 6 ? 1 : 0);
        }
        score = -this.negamax(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true);
        if (reduction && score > alpha) score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.undo();

      if (score > best) {
        best = score;
        bestMove = move;
        if (score > alpha) alpha = score;
        if (alpha >= beta) {
          if (quiet) {
            if (this.killers[ply * 2] !== move) {
              this.killers[ply * 2 + 1] = this.killers[ply * 2];
              this.killers[ply * 2] = move;
            }
            this.history[(mover << 7) | moveTo(move)] += depth * depth;
          }
          break;
        }
      }
    }

    // No legal moves: checkmate (sooner is worse) or stalemate.
    if (legal === 0) return inCheck ? -MATE + ply : 0;

    this.ttKey[slot] = pos.hashHi;
    this.ttMove[slot] = bestMove;
    this.ttScore[slot] = toTable(best, ply);
    this.ttDepth[slot] = depth;
    this.ttBound[slot] = best >= beta ? LOWER : best > originalAlpha ? EXACT : UPPER;
    return best;
  }

  /** Plays out captures so that the score is never taken in the middle of an exchange. */
  private quiescence(alpha: number, beta: number, ply: number): number {
    const { pos } = this;
    const standPat = evaluate(pos);
    if (ply >= MAX_PLY - 1 || standPat >= beta) return standPat;
    if (standPat > alpha) alpha = standPat;

    let best = standPat;
    const count = pos.generate(this.moves[ply], true);
    this.orderMoves(ply, count, 0);
    for (let i = 0; i < count; i++) {
      const move = this.pickNext(ply, i, count);
      const victim = isEnPassant(move) ? PAWN : pos.board[moveTo(move)] & 7;
      // Even winning this piece for free would not reach alpha.
      if (!movePromotion(move) && standPat + MG_VALUE[victim] + 200 < alpha) continue;
      if (!pos.make(move)) continue;
      this.countNode();
      const score = -this.quiescence(-beta, -alpha, ply + 1);
      pos.undo();
      if (score > best) {
        best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
    }
    return best;
  }

  private countNode(): void {
    if ((++this.nodes & 2047) === 0 && this.canStop && performance.now() > this.deadline) {
      throw new OutOfTime();
    }
  }

  /** Scores moves by how promising they look. Good ordering is what makes alpha-beta fast. */
  private orderMoves(ply: number, count: number, ttMove: Move): void {
    const { board } = this.pos;
    const moves = this.moves[ply], orders = this.orders[ply];
    const killer1 = this.killers[ply * 2], killer2 = this.killers[ply * 2 + 1];
    for (let i = 0; i < count; i++) {
      const move = moves[i];
      const mover = board[moveFrom(move)];
      const victim = isEnPassant(move) ? PAWN : board[moveTo(move)] & 7;
      const promotion = movePromotion(move);
      let order: number;
      if (move === ttMove) order = 2_000_000_000;
      // Most valuable victim first, then least valuable attacker.
      else if (victim) order = 1_900_000_000 + victim * 100 + (KING - (mover & 7)) + promotion;
      else if (promotion) order = promotion === QUEEN ? 1_850_000_000 : 0;
      else if (move === killer1) order = 1_800_000_001;
      else if (move === killer2) order = 1_800_000_000;
      else order = Math.min(this.history[(mover << 7) | moveTo(move)], 1_700_000_000);
      orders[i] = order;
    }
  }

  /** Swaps the best remaining move into place `i`. Cheaper than sorting, since most lists are cut short. */
  private pickNext(ply: number, i: number, count: number): Move {
    const moves = this.moves[ply], orders = this.orders[ply];
    let best = i;
    for (let j = i + 1; j < count; j++) if (orders[j] > orders[best]) best = j;
    const move = moves[best], order = orders[best];
    moves[best] = moves[i];
    orders[best] = orders[i];
    moves[i] = move;
    orders[i] = order;
    return move;
  }

  /** Follows the best moves stored in the table to show what the engine expects. */
  private principalVariation(first: Move, depth: number): string[] {
    const { pos } = this;
    const line: string[] = [];
    let move = first;
    while (move && line.length < Math.max(1, depth)) {
      if (!pos.legalMoves().includes(move)) break;
      pos.make(move);
      line.push(moveToUci(move));
      if (pos.isRepetition(this.rootPly)) break;
      const slot = pos.hashLo & TT_MASK;
      move = this.ttBound[slot] && this.ttKey[slot] === pos.hashHi ? this.ttMove[slot] : 0;
    }
    for (let i = 0; i < line.length; i++) pos.undo();
    return line;
  }
}

// Mate scores are stored relative to the position itself, since it can be reached at different depths.
function toTable(score: number, ply: number): number {
  return score > MATE_ZONE ? score + ply : score < -MATE_ZONE ? score - ply : score;
}
function fromTable(score: number, ply: number): number {
  return score > MATE_ZONE ? score - ply : score < -MATE_ZONE ? score + ply : score;
}
