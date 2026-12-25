import { Chess } from 'chess.js';
import { LEVELS } from './levels';

export interface SavedGame {
  moves: string[];
  playerColor: 'w' | 'b';
  level: number;
}

const KEY = 'chess-ai-game';

/** The saved game, or null if there is none or it cannot be replayed. */
export function loadGame(): SavedGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedGame | null;
    if (!saved || !LEVELS[saved.level] || !['w', 'b'].includes(saved.playerColor)) return null;
    replay(saved.moves);
    return saved;
  } catch {
    return null;
  }
}

export function saveGame(game: SavedGame): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(game));
  } catch {
    // Storage can be full or blocked. The game still works, it just will not survive a reload.
  }
}

/** Rebuilds a game from its moves. Throws if one is illegal. */
export function replay(moves: string[]): Chess {
  const chess = new Chess();
  for (const move of moves) chess.move(move);
  return chess;
}
