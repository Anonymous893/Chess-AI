import type { Color, PieceSymbol } from 'chess.js';

const images = import.meta.glob<string>('../assets/pieces/*.svg', { eager: true, query: '?url', import: 'default' });

export const pieceImage = (color: Color, type: PieceSymbol) =>
  images[`../assets/pieces/${color}${type.toUpperCase()}.svg`];

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};
export const PIECE_POINTS: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
