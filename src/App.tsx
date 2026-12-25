import { useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { type Side, StartScreen } from './components/StartScreen';
import { loadGame, replay, type SavedGame } from './game/storage';

export function App() {
  /** The game being played, or null on the start screen. */
  const [game, setGame] = useState<SavedGame | null>(null);
  if (game) return <GameScreen initial={game} onLeave={() => setGame(null)} />;

  const saved = loadGame();
  const start = (side: Side, level: number) => setGame({
    moves: [],
    playerColor: side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side,
    level,
  });
  return (
    <StartScreen level={saved?.level ?? 2} onStart={start} onContinue={() => setGame(saved)}
      canContinue={!!saved && saved.moves.length > 0 && !replay(saved.moves).isGameOver()} />
  );
}
