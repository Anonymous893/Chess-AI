import type { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bookMove } from '../engine/book';
import type { SearchInfo } from '../engine/search';
import { EngineClient } from './engineClient';
import { LEVELS } from './levels';
import { replay, saveGame, type SavedGame } from './storage';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** Shortest time the computer takes to move, so that its reply can be followed. */
const MIN_REPLY_MS = 450;

export interface Analysis extends SearchInfo {
  /** The expected line in standard notation. */
  sanLine: string[];
}

export interface GameResult {
  title: string;
  detail: string;
}

export function useGame(initial: SavedGame) {
  const [moves, setMoves] = useState(initial.moves);
  const [playerColor, setPlayerColor] = useState(initial.playerColor);
  const [level, setLevel] = useState(initial.level);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [hint, setHint] = useState<{ from: string; to: string } | null>(null);
  const [hintPending, setHintPending] = useState(false);
  const [engineFailed, setEngineFailed] = useState(false);
  const engine = useRef<EngineClient>(null);
  engine.current ??= new EngineClient();

  const chess = useMemo(() => replay(moves), [moves]);
  const isOver = chess.isGameOver();
  const isPlayerTurn = !isOver && chess.turn() === playerColor;
  const isThinking = !isOver && !isPlayerTurn && !engineFailed;

  useEffect(() => saveGame({ moves, playerColor, level }), [moves, playerColor, level]);
  useEffect(() => () => engine.current?.cancel(), []);

  const showAnalysis = useCallback((info: SearchInfo, played: string[]) => {
    const line = replay(played);
    setAnalysis({ ...info, sanLine: info.line.map((move) => line.move(move).san) });
  }, []);

  // The computer's turn. Changing the level or taking back a move cancels and restarts this.
  useEffect(() => {
    if (!isThinking) return;
    const client = engine.current!;
    const start = performance.now();
    let timer = 0;
    const play = (move: string) => {
      const wait = Math.max(0, MIN_REPLY_MS - (performance.now() - start));
      timer = window.setTimeout(() => setMoves([...moves, move]), wait);
    };

    const fromBook = bookMove(moves);
    if (fromBook) {
      setAnalysis(null);
      play(fromBook);
    } else {
      const { maxDepth, maxTimeMs, randomness } = LEVELS[level];
      client.search({ fen: START_FEN, moves, maxDepth, maxTimeMs, randomness }, {
        onProgress: (info) => showAnalysis(info, moves),
        onDone: (info) => {
          showAnalysis(info, moves);
          if (info.move) play(info.move);
        },
        onError: () => setEngineFailed(true),
      });
    }
    return () => {
      window.clearTimeout(timer);
      client.cancel();
    };
  }, [isThinking, moves, level, showAnalysis]);

  const clearHint = () => {
    if (hintPending) engine.current!.cancel();
    setHintPending(false);
    setHint(null);
  };

  return {
    chess, moves, playerColor, level, analysis, hint, hintPending, isOver, isPlayerTurn, isThinking, engineFailed,
    result: isOver ? describeResult(chess, playerColor) : null,
    canTakeBack: moves.length > (playerColor === 'w' ? 0 : 1),
    setLevel,

    /** Plays the player's move, given in UCI form. It must be legal. */
    move(uci: string) {
      if (!isPlayerTurn) return;
      clearHint();
      setMoves([...moves, uci]);
    },

    /** Goes back to the player's previous turn. */
    takeBack() {
      clearHint();
      const playerParity = playerColor === 'w' ? 0 : 1;
      let length = moves.length - 1;
      while (length > 0 && length % 2 !== playerParity) length--;
      setAnalysis(null);
      setMoves(moves.slice(0, length));
    },

    askHint() {
      if (!isPlayerTurn || hintPending) return;
      setHintPending(true);
      engine.current!.search({ fen: START_FEN, moves, maxDepth: 60, maxTimeMs: 800 }, {
        onDone: (info) => {
          setHintPending(false);
          showAnalysis(info, moves);
          if (info.move) setHint({ from: info.move.slice(0, 2), to: info.move.slice(2, 4) });
        },
        onError: () => {
          setHintPending(false);
          setEngineFailed(true);
        },
      });
    },

    retryEngine: () => setEngineFailed(false),

    newGame(color: 'w' | 'b', newLevel: number) {
      clearHint();
      setEngineFailed(false);
      setAnalysis(null);
      setMoves([]);
      setPlayerColor(color);
      setLevel(newLevel);
    },
  };
}

function describeResult(chess: Chess, playerColor: 'w' | 'b'): GameResult {
  if (chess.isCheckmate()) {
    return chess.turn() === playerColor
      ? { title: 'Checkmate, you lost', detail: 'The computer has your king.' }
      : { title: 'Checkmate, you won', detail: 'The computer has no way out.' };
  }
  const detail = chess.isStalemate() ? 'Stalemate: there is no legal move left.'
    : chess.isThreefoldRepetition() ? 'The same position came up three times.'
    : chess.isInsufficientMaterial() ? 'Neither side has enough pieces left to give mate.'
    : 'Fifty moves passed without a capture or a pawn move.';
  return { title: 'Draw', detail };
}
