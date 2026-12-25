import { BISHOP, BLACK, PAWN, type Position, ROOK, WHITE } from './position';

const PASSED_MG = [0, 5, 10, 15, 30, 55, 90, 0];
const PASSED_EG = [0, 10, 18, 35, 65, 110, 170, 0];
const MAX_PHASE = 24;

// Scratch space, reused so that evaluating a position allocates nothing.
// Files are stored at index 1-8, so the neighbours of the a and h files need no special case.
const whiteCount = new Int8Array(10), blackCount = new Int8Array(10);
/** Row of each side's least advanced pawn on every file. */
const whiteRear = new Int8Array(10), blackRear = new Int8Array(10);

/** Static score in centipawns, from the point of view of the side to move. */
export function evaluate(pos: Position): number {
  const { board } = pos;
  let { mg, eg } = pos;
  let whiteBishops = 0, blackBishops = 0;
  whiteCount.fill(0);
  blackCount.fill(0);
  whiteRear.fill(-1);
  blackRear.fill(8);
  let whiteUnits = 0, blackUnits = 0;

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 8) { sq += 7; continue; }
    const piece = board[sq];
    if (!piece) continue;
    const black = piece & 8;
    const type = piece & 7;
    if (black) blackUnits++; else whiteUnits++;
    if (type === PAWN) {
      const file = (sq & 7) + 1, row = sq >> 4;
      if (black) {
        blackCount[file]++;
        if (row < blackRear[file]) blackRear[file] = row;
      } else {
        whiteCount[file]++;
        if (row > whiteRear[file]) whiteRear[file] = row;
      }
    } else if (type === BISHOP) {
      if (black) blackBishops++; else whiteBishops++;
    }
  }

  if (whiteBishops > 1) { mg += 25; eg += 45; }
  if (blackBishops > 1) { mg -= 25; eg -= 45; }

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 8) { sq += 7; continue; }
    const piece = board[sq];
    const type = piece & 7;
    if (type !== PAWN && type !== ROOK) continue;
    const file = (sq & 7) + 1, row = sq >> 4;
    const white = (piece & 8) === WHITE;
    const own = white ? whiteCount : blackCount;
    const sign = white ? 1 : -1;
    if (type === ROOK) {
      if (!own[file]) {
        const open = !(white ? blackCount : whiteCount)[file];
        mg += sign * (open ? 28 : 13);
        eg += sign * (open ? 12 : 8);
      }
      continue;
    }
    if (own[file] > 1) { mg -= sign * 6; eg -= sign * 14; }
    if (!own[file - 1] && !own[file + 1]) { mg -= sign * 12; eg -= sign * 12; }
    // Passed: no enemy pawn ahead on this file or its neighbours can stop it.
    // A black pawn is "ahead" of a white one when its row is smaller, and the reverse.
    const passed = white
      ? blackRear[file] >= row && blackRear[file - 1] >= row && blackRear[file + 1] >= row
      : whiteRear[file] <= row && whiteRear[file - 1] <= row && whiteRear[file + 1] <= row;
    if (passed) {
      const advanced = white ? 7 - row : row;
      mg += sign * PASSED_MG[advanced];
      eg += sign * PASSED_EG[advanced];
    }
  }

  // Against a bare king, drive it to the edge and bring our own king closer to give mate.
  if (whiteUnits === 1 || blackUnits === 1) {
    const w = pos.whiteKing, b = pos.blackKing;
    const loser = whiteUnits === 1 ? w : b;
    const edge = Math.abs((loser & 7) * 2 - 7) + Math.abs((loser >> 4) * 2 - 7);
    const distance = Math.abs((w & 7) - (b & 7)) + Math.abs((w >> 4) - (b >> 4));
    eg += (whiteUnits === 1 ? -1 : 1) * (edge * 8 + (14 - distance) * 6);
  }

  const phase = Math.min(pos.phase, MAX_PHASE);
  const score = Math.trunc((mg * phase + eg * (MAX_PHASE - phase)) / MAX_PHASE);
  return (pos.side === BLACK ? -score : score) + 10;
}
