import { EG_TABLE, MG_TABLE, PHASE_WEIGHT } from './tables';

/**
 * Board state with fast make/undo.
 *
 * Squares use the 0x88 layout: `square = row * 16 + file`, with row 0 being rank 8.
 * A square is off the board exactly when `square & 0x88` is non-zero.
 * A piece is its type (1-6), plus 8 when it is black. 0 is an empty square.
 */
export const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
export const WHITE = 0, BLACK = 8;

const CASTLE_WK = 1, CASTLE_WQ = 2, CASTLE_BK = 4, CASTLE_BQ = 8;

/** A move packed in an integer: from (7 bits), to (7), promotion type (3), flag (2). */
export type Move = number;
const FLAG_EP = 1 << 17, FLAG_CASTLE = 1 << 18;
export const moveFrom = (m: Move) => m & 127;
export const moveTo = (m: Move) => (m >> 7) & 127;
export const movePromotion = (m: Move) => (m >> 14) & 7;
export const isEnPassant = (m: Move) => (m & FLAG_EP) !== 0;

const KNIGHT_STEPS = [-33, -31, -18, -14, 14, 18, 31, 33];
const BISHOP_STEPS = [-17, -15, 15, 17];
const ROOK_STEPS = [-16, -1, 1, 16];
const KING_STEPS = [...BISHOP_STEPS, ...ROOK_STEPS];
const STEPS = [[], [], KNIGHT_STEPS, BISHOP_STEPS, ROOK_STEPS, KING_STEPS, KING_STEPS];

/** Castling rights that survive a move touching each square. */
const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0x70] = 15 ^ CASTLE_WQ;
CASTLE_MASK[0x74] = 15 ^ (CASTLE_WK | CASTLE_WQ);
CASTLE_MASK[0x77] = 15 ^ CASTLE_WK;
CASTLE_MASK[0x00] = 15 ^ CASTLE_BQ;
CASTLE_MASK[0x04] = 15 ^ (CASTLE_BK | CASTLE_BQ);
CASTLE_MASK[0x07] = 15 ^ CASTLE_BK;

// Zobrist keys: two independent 32-bit halves, from a fixed seed so runs are repeatable.
let seed = 0x9e3779b9;
function random32(): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) | 0;
}
const randomTable = (size: number) => Int32Array.from({ length: size }, random32);
const PIECE_LO = randomTable(16 << 7), PIECE_HI = randomTable(16 << 7);
const CASTLE_LO = randomTable(16), CASTLE_HI = randomTable(16);
const EP_LO = randomTable(128), EP_HI = randomTable(128);
const SIDE_LO = random32(), SIDE_HI = random32();

const PIECE_CHARS = '.PNBRQK..pnbrqk.';
const MAX_PLIES = 2048;

export const squareName = (sq: number) => 'abcdefgh'[sq & 7] + (8 - (sq >> 4));
const parseSquare = (name: string) => ((8 - Number(name[1])) << 4) | 'abcdefgh'.indexOf(name[0]);

export function moveToUci(m: Move): string {
  const promotion = movePromotion(m);
  return squareName(moveFrom(m)) + squareName(moveTo(m)) + (promotion ? ' nbrq'[promotion - 1] : '');
}

export class Position {
  readonly board = new Uint8Array(128);
  side = WHITE;
  castling = 0;
  /** Square behind a pawn that just moved two squares, only if it can be captured. -1 if none. */
  epSquare = -1;
  halfmoves = 0;
  whiteKing = 0;
  blackKing = 0;
  /** Running totals from White's point of view, updated by every put/remove. */
  mg = 0;
  eg = 0;
  phase = 0;
  hashLo = 0;
  hashHi = 0;
  /** Number of moves made since the starting FEN. */
  ply = 0;

  private readonly undoMove = new Int32Array(MAX_PLIES);
  private readonly undoCaptured = new Uint8Array(MAX_PLIES);
  private readonly undoCastling = new Uint8Array(MAX_PLIES);
  private readonly undoEp = new Int8Array(MAX_PLIES);
  private readonly undoHalfmoves = new Uint16Array(MAX_PLIES);
  private readonly historyLo = new Int32Array(MAX_PLIES);
  private readonly historyHi = new Int32Array(MAX_PLIES);

  constructor(fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1') {
    const [placement, side, castling, ep, halfmoves] = fen.split(' ');
    placement.split('/').forEach((rank, row) => {
      let file = 0;
      for (const c of rank) {
        if (c >= '1' && c <= '8') file += Number(c);
        else this.put(PIECE_CHARS.indexOf(c), (row << 4) | file++);
      }
    });
    if (castling.includes('K')) this.castling |= CASTLE_WK;
    if (castling.includes('Q')) this.castling |= CASTLE_WQ;
    if (castling.includes('k')) this.castling |= CASTLE_BK;
    if (castling.includes('q')) this.castling |= CASTLE_BQ;
    this.hashLo ^= CASTLE_LO[this.castling];
    this.hashHi ^= CASTLE_HI[this.castling];
    if (side === 'b') this.flipSide();
    if (ep && ep !== '-') this.setEp(parseSquare(ep));
    this.halfmoves = Number(halfmoves ?? 0);
  }

  private put(piece: number, sq: number): void {
    const i = (piece << 7) | sq;
    this.board[sq] = piece;
    this.mg += MG_TABLE[i];
    this.eg += EG_TABLE[i];
    this.phase += PHASE_WEIGHT[piece & 7];
    this.hashLo ^= PIECE_LO[i];
    this.hashHi ^= PIECE_HI[i];
    if (piece === KING) this.whiteKing = sq;
    else if (piece === (KING | BLACK)) this.blackKing = sq;
  }

  private remove(sq: number): void {
    const piece = this.board[sq];
    const i = (piece << 7) | sq;
    this.board[sq] = 0;
    this.mg -= MG_TABLE[i];
    this.eg -= EG_TABLE[i];
    this.phase -= PHASE_WEIGHT[piece & 7];
    this.hashLo ^= PIECE_LO[i];
    this.hashHi ^= PIECE_HI[i];
  }

  private flipSide(): void {
    this.side ^= BLACK;
    this.hashLo ^= SIDE_LO;
    this.hashHi ^= SIDE_HI;
  }

  /** Records an en passant square for the side to move, if one of its pawns stands next to it. */
  private setEp(sq: number): void {
    const back = this.side === WHITE ? 16 : -16;
    const pawn = PAWN | this.side;
    const a = sq + back - 1, b = sq + back + 1;
    if ((!(a & 0x88) && this.board[a] === pawn) || (!(b & 0x88) && this.board[b] === pawn)) {
      this.epSquare = sq;
      this.hashLo ^= EP_LO[sq];
      this.hashHi ^= EP_HI[sq];
    }
  }

  private clearEp(): void {
    if (this.epSquare >= 0) {
      this.hashLo ^= EP_LO[this.epSquare];
      this.hashHi ^= EP_HI[this.epSquare];
      this.epSquare = -1;
    }
  }

  isAttacked(sq: number, by: number): boolean {
    const { board } = this;
    const pawnStep = by === WHITE ? 16 : -16;
    const pawn = PAWN | by;
    let s = sq + pawnStep - 1;
    if (!(s & 0x88) && board[s] === pawn) return true;
    s = sq + pawnStep + 1;
    if (!(s & 0x88) && board[s] === pawn) return true;
    for (let i = 0; i < 8; i++) {
      s = sq + KNIGHT_STEPS[i];
      if (!(s & 0x88) && board[s] === (KNIGHT | by)) return true;
    }
    for (let i = 0; i < 8; i++) {
      const step = KING_STEPS[i];
      const slider = i < 4 ? BISHOP : ROOK;
      s = sq + step;
      if (s & 0x88) continue;
      if (board[s] === (KING | by)) return true;
      while (!(s & 0x88)) {
        const piece = board[s];
        if (piece) {
          if (piece === (slider | by) || piece === (QUEEN | by)) return true;
          break;
        }
        s += step;
      }
    }
    return false;
  }

  inCheck(): boolean {
    return this.isAttacked(this.side === WHITE ? this.whiteKing : this.blackKing, this.side ^ BLACK);
  }

  /**
   * Writes pseudo-legal moves into `out` and returns how many there are. Some may leave
   * the king in check; `make` reports those. With `noisyOnly`, only captures and promotions.
   */
  generate(out: Int32Array, noisyOnly = false): number {
    const { board, side } = this;
    let n = 0;
    for (let from = 0; from < 128; from++) {
      if (from & 8) { from += 7; continue; }
      const piece = board[from];
      if (!piece || (piece & 8) !== side) continue;
      const type = piece & 7;
      if (type === PAWN) {
        const step = side === WHITE ? -16 : 16;
        const row = from >> 4;
        const promotes = row === (side === WHITE ? 1 : 6);
        let to = from + step;
        if (!board[to]) {
          if (promotes) {
            for (let p = QUEEN; p >= KNIGHT; p--) out[n++] = from | (to << 7) | (p << 14);
          } else if (!noisyOnly) {
            out[n++] = from | (to << 7);
            if (row === (side === WHITE ? 6 : 1) && !board[to + step]) out[n++] = from | ((to + step) << 7);
          }
        }
        for (let d = -1; d <= 1; d += 2) {
          to = from + step + d;
          if (to & 0x88) continue;
          const target = board[to];
          if (target && (target & 8) !== side) {
            if (promotes) for (let p = QUEEN; p >= KNIGHT; p--) out[n++] = from | (to << 7) | (p << 14);
            else out[n++] = from | (to << 7);
          } else if (to === this.epSquare) {
            out[n++] = from | (to << 7) | FLAG_EP;
          }
        }
        continue;
      }
      const steps = STEPS[type];
      const slides = type === BISHOP || type === ROOK || type === QUEEN;
      for (let i = 0; i < steps.length; i++) {
        let to = from + steps[i];
        while (!(to & 0x88)) {
          const target = board[to];
          if (target) {
            if ((target & 8) !== side) out[n++] = from | (to << 7);
            break;
          }
          if (!noisyOnly) out[n++] = from | (to << 7);
          if (!slides) break;
          to += steps[i];
        }
      }
      if (type === KING && !noisyOnly && this.castling) {
        const [short, long] = side === WHITE ? [CASTLE_WK, CASTLE_WQ] : [CASTLE_BK, CASTLE_BQ];
        const enemy = side ^ BLACK;
        // The king may not castle out of or through check. `make` rejects castling into check.
        if (this.castling & short && !board[from + 1] && !board[from + 2] &&
            !this.isAttacked(from, enemy) && !this.isAttacked(from + 1, enemy)) {
          out[n++] = from | ((from + 2) << 7) | FLAG_CASTLE;
        }
        if (this.castling & long && !board[from - 1] && !board[from - 2] && !board[from - 3] &&
            !this.isAttacked(from, enemy) && !this.isAttacked(from - 1, enemy)) {
          out[n++] = from | ((from - 2) << 7) | FLAG_CASTLE;
        }
      }
    }
    return n;
  }

  private pushHistory(move: Move, captured: number): void {
    const { ply } = this;
    this.undoMove[ply] = move;
    this.undoCaptured[ply] = captured;
    this.undoCastling[ply] = this.castling;
    this.undoEp[ply] = this.epSquare;
    this.undoHalfmoves[ply] = this.halfmoves;
    this.historyLo[ply] = this.hashLo;
    this.historyHi[ply] = this.hashHi;
    this.ply++;
  }

  /** Plays a pseudo-legal move. If it leaves the mover in check, takes it back and returns false. */
  make(move: Move): boolean {
    const from = moveFrom(move), to = moveTo(move), promotion = movePromotion(move);
    const { side } = this;
    const piece = this.board[from];
    const captureSquare = move & FLAG_EP ? to + (side === WHITE ? 16 : -16) : to;
    const captured = this.board[captureSquare];
    this.pushHistory(move, captured);

    this.clearEp();
    if (captured) this.remove(captureSquare);
    this.remove(from);
    this.put(promotion ? promotion | side : piece, to);
    if (move & FLAG_CASTLE) {
      const short = to > from;
      const rookFrom = short ? to + 1 : to - 2;
      this.remove(rookFrom);
      this.put(ROOK | side, short ? to - 1 : to + 1);
    }

    const castling = this.castling & CASTLE_MASK[from] & CASTLE_MASK[to];
    if (castling !== this.castling) {
      this.hashLo ^= CASTLE_LO[this.castling] ^ CASTLE_LO[castling];
      this.hashHi ^= CASTLE_HI[this.castling] ^ CASTLE_HI[castling];
      this.castling = castling;
    }

    const isPawn = (piece & 7) === PAWN;
    this.halfmoves = isPawn || captured ? 0 : this.halfmoves + 1;
    this.flipSide();
    if (isPawn && Math.abs(to - from) === 32) this.setEp((from + to) >> 1);

    if (this.isAttacked(side === WHITE ? this.whiteKing : this.blackKing, side ^ BLACK)) {
      this.undo();
      return false;
    }
    return true;
  }

  undo(): void {
    const ply = --this.ply;
    const move = this.undoMove[ply];
    this.side ^= BLACK;
    if (move) {
      const from = moveFrom(move), to = moveTo(move);
      const { side } = this;
      const piece = movePromotion(move) ? PAWN | side : this.board[to];
      if (move & FLAG_CASTLE) {
        const short = to > from;
        this.remove(short ? to - 1 : to + 1);
        this.put(ROOK | side, short ? to + 1 : to - 2);
      }
      this.remove(to);
      this.put(piece, from);
      const captured = this.undoCaptured[ply];
      if (captured) this.put(captured, move & FLAG_EP ? to + (side === WHITE ? 16 : -16) : to);
    }
    this.castling = this.undoCastling[ply];
    this.epSquare = this.undoEp[ply];
    this.halfmoves = this.undoHalfmoves[ply];
    this.hashLo = this.historyLo[ply];
    this.hashHi = this.historyHi[ply];
  }

  /** Passes the turn. Used by the search to test how strong a position is. */
  makeNull(): void {
    this.pushHistory(0, 0);
    this.clearEp();
    this.halfmoves++;
    this.flipSide();
  }

  legalMoves(): Move[] {
    const buffer = new Int32Array(256);
    const count = this.generate(buffer);
    return Array.from(buffer.subarray(0, count)).filter((move) => {
      if (!this.make(move)) return false;
      this.undo();
      return true;
    });
  }

  makeUci(uci: string): void {
    const move = this.legalMoves().find((m) => moveToUci(m) === uci);
    if (!move) throw new Error(`Illegal move: ${uci}`);
    this.make(move);
  }

  /**
   * True if this position counts as a repetition: once is enough when the earlier
   * occurrence is inside the search (at or after `rootPly`), otherwise it must be the third.
   */
  isRepetition(rootPly: number): boolean {
    let seen = 0;
    const oldest = Math.max(0, this.ply - this.halfmoves);
    for (let i = this.ply - 4; i >= oldest; i -= 2) {
      if (this.historyLo[i] === this.hashLo && this.historyHi[i] === this.hashHi) {
        if (i >= rootPly || ++seen === 2) return true;
      }
    }
    return false;
  }

  /** Neither side can possibly mate: bare kings, or one extra knight or bishop. */
  isInsufficientMaterial(): boolean {
    if (this.phase > 1) return false;
    for (let sq = 0; sq < 128; sq++) {
      if (!(sq & 0x88) && (this.board[sq] & 7) === PAWN) return false;
    }
    return true;
  }

  /** The side to move has something besides king and pawns. */
  hasPieces(): boolean {
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const piece = this.board[sq], type = piece & 7;
      if (piece && (piece & 8) === this.side && type !== PAWN && type !== KING) return true;
    }
    return false;
  }
}
