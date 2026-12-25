import type { Chess, Color, PieceSymbol } from 'chess.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LEVELS } from '../game/levels';
import { replay, type SavedGame } from '../game/storage';
import { type Analysis, useGame } from '../game/useGame';
import { Board } from './Board';
import { PIECE_POINTS, pieceImage } from './pieces';

interface Props {
  initial: SavedGame;
  onLeave: () => void;
}

export function GameScreen({ initial, onLeave }: Props) {
  const game = useGame(initial);
  const { chess, moves, playerColor, analysis } = game;
  const [flipped, setFlipped] = useState(false);
  /** How many moves are shown on the board. Null follows the game. */
  const [viewed, setViewed] = useState<number | null>(null);
  const [copied, setCopied] = useState('');
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setViewed(null);
    setDismissed(false);
  }, [moves]);

  const shownCount = viewed ?? moves.length;
  const shown = useMemo(() => (viewed === null ? chess : replay(moves.slice(0, viewed))), [chess, moves, viewed]);
  const show = (count: number) => {
    const clamped = Math.min(moves.length, Math.max(0, count));
    setViewed(clamped === moves.length ? null : clamped);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLSelectElement) return;
      if (event.key === 'ArrowLeft') show(shownCount - 1);
      else if (event.key === 'ArrowRight') show(shownCount + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const orientation: Color = flipped === (playerColor === 'w') ? 'b' : 'w';
  const computerColor: Color = playerColor === 'w' ? 'b' : 'w';
  const status = game.result ? game.result.title
    : game.engineFailed ? 'The engine stopped'
    : viewed !== null ? 'Looking back'
    : game.isThinking ? 'Computer is thinking'
    : chess.inCheck() ? 'You are in check' : 'Your move';

  async function copyPgn() {
    const copy = replay(moves);
    copy.setHeader('White', playerColor === 'w' ? 'Player' : 'Chess AI');
    copy.setHeader('Black', playerColor === 'w' ? 'Chess AI' : 'Player');
    try {
      await navigator.clipboard.writeText(copy.pgn());
      setCopied('Copied');
    } catch {
      setCopied('Could not copy');
    }
    window.setTimeout(() => setCopied(''), 2000);
  }

  const seat = (color: Color) => (
    <Seat name={color === playerColor ? 'You' : `Computer, ${LEVELS[game.level].name.toLowerCase()}`}
      color={color} chess={shown} active={!game.isOver && chess.turn() === color} />
  );

  return (
    <main className="game">
      <header>
        <button type="button" className="brand" onClick={onLeave} aria-label="Back to the start screen">Chess AI</button>
        <p className="status" role="status">{status}</p>
      </header>

      <section className="table" aria-label="Game">
        {seat(orientation === playerColor ? computerColor : playerColor)}
        <div className="play">
          <EvalBar analysis={analysis} orientation={orientation}
            winner={chess.isCheckmate() ? (chess.turn() === 'w' ? 'b' : 'w') : null} />
          <div className="frame">
            <Board chess={shown} orientation={orientation} onMove={game.move}
              movable={game.isPlayerTurn && viewed === null ? playerColor : null}
              hint={viewed === null ? game.hint : null} />
            {game.result && !dismissed && viewed === null && (
              <div className="result" role="alertdialog" aria-labelledby="result-title">
                <h2 id="result-title">{game.result.title}</h2>
                <p>{game.result.detail}</p>
                <div className="actions">
                  <button type="button" className="primary" onClick={() => game.newGame(playerColor, game.level)}>Play again</button>
                  <button type="button" onClick={() => setDismissed(true)}>See the board</button>
                </div>
              </div>
            )}
          </div>
        </div>
        {seat(orientation)}
      </section>

      <aside>
        {game.engineFailed && (
          <p className="failure">The engine stopped unexpectedly. <button type="button" onClick={game.retryEngine}>Try again</button></p>
        )}
        <div className="controls">
          <button type="button" onClick={game.takeBack} disabled={!game.canTakeBack}>Take back</button>
          <button type="button" onClick={game.askHint} disabled={!game.isPlayerTurn || game.hintPending || viewed !== null}>
            {game.hintPending ? 'Looking…' : 'Hint'}
          </button>
          <button type="button" onClick={() => setFlipped(!flipped)}>Flip board</button>
          <button type="button" onClick={onLeave}>New game</button>
        </div>
        <label className="level" htmlFor="level">
          Opponent
          <select id="level" value={game.level} onChange={(event) => game.setLevel(Number(event.target.value))}>
            {LEVELS.map(({ name }, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
        <MoveList sans={chess.history()} shownCount={shownCount} onShow={show} />
        <div className="browse">
          <button type="button" aria-label="First position" onClick={() => show(0)} disabled={shownCount === 0}>«</button>
          <button type="button" aria-label="Previous move" onClick={() => show(shownCount - 1)} disabled={shownCount === 0}>‹</button>
          <button type="button" aria-label="Next move" onClick={() => show(shownCount + 1)} disabled={viewed === null}>›</button>
          <button type="button" aria-label="Latest position" onClick={() => show(moves.length)} disabled={viewed === null}>»</button>
          <button type="button" onClick={copyPgn} disabled={!moves.length}>{copied || 'Copy PGN'}</button>
        </div>
        <Thinking analysis={analysis} />
      </aside>
    </main>
  );
}

function Seat({ name, color, chess, active }: { name: string; color: Color; chess: Chess; active: boolean }) {
  const captured = chess.history({ verbose: true })
    .filter((move) => move.captured && move.color === color)
    .map((move) => move.captured!)
    .sort((a, b) => PIECE_POINTS[a] - PIECE_POINTS[b]);
  const lead = chess.board().flat().reduce(
    (sum, piece) => sum + (piece ? PIECE_POINTS[piece.type] * (piece.color === color ? 1 : -1) : 0), 0);
  return (
    <div className={`seat${active ? ' active' : ''}`}>
      <span className="name">{name}</span>
      <span className="captured">
        {captured.map((type: PieceSymbol, i) => (
          <img key={i} src={pieceImage(color === 'w' ? 'b' : 'w', type)} alt="" />
        ))}
        {lead > 0 && <span aria-label={`${lead} points ahead`}>+{lead}</span>}
      </span>
    </div>
  );
}


function formatScore({ score, mateIn }: Analysis): string {
  if (mateIn !== null) return `${mateIn < 0 ? '−' : ''}M${Math.abs(mateIn)}`;
  const pawns = Math.abs(score / 100).toFixed(1);
  return `${score < 0 && pawns !== '0.0' ? '−' : '+'}${pawns}`;
}

/** White's share of the bar grows as White's position improves. */
function EvalBar({ analysis, orientation, winner }: { analysis: Analysis | null; orientation: Color; winner: Color | null }) {
  const share = winner ? (winner === 'w' ? 100 : 0)
    : !analysis ? 50
    : analysis.mateIn !== null ? (analysis.mateIn > 0 ? 97 : 3)
    : 100 / (1 + Math.exp(-0.004 * analysis.score));
  const label = analysis ? `Evaluation ${formatScore(analysis)}, positive is better for White` : 'Evaluation: even';
  return (
    <div className={`evalbar ${orientation === 'w' ? '' : 'flipped'}`} role="img" aria-label={label} title={label}>
      <div style={{ transform: `scaleY(${share / 100})` }} />
    </div>
  );
}

function MoveList({ sans, shownCount, onShow }: { sans: string[]; shownCount: number; onShow: (count: number) => void }) {
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    // Scroll the list only, never the page.
    const list = listRef.current!;
    const current = list.querySelector<HTMLElement>('[aria-current]');
    if (current) list.scrollTop = current.offsetTop - list.clientHeight / 2;
  }, [shownCount, sans.length]);

  const button = (index: number) => sans[index] && (
    <button type="button" aria-current={index === shownCount - 1 ? 'step' : undefined} onClick={() => onShow(index + 1)}>
      {sans[index]}
    </button>
  );
  return (
    <ol className="moves" ref={listRef} aria-label="Moves">
      {sans.length === 0 && <li className="empty">Moves appear here as you play.</li>}
      {Array.from({ length: Math.ceil(sans.length / 2) }, (_, i) => (
        <li key={i}><span>{i + 1}.</span>{button(i * 2)}{button(i * 2 + 1)}</li>
      ))}
    </ol>
  );
}

function Thinking({ analysis }: { analysis: Analysis | null }) {
  const perSecond = analysis && analysis.timeMs >= 1 ? (analysis.nodes / analysis.timeMs) * 1000 : null;
  const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
  const facts = [
    ['Score', analysis ? formatScore(analysis) : '–'],
    ['Depth', analysis ? String(analysis.depth) : '–'],
    ['Positions', analysis ? compact.format(analysis.nodes) : '–'],
    ['Per second', perSecond ? compact.format(perSecond) : '–'],
    ['Time', analysis ? `${(analysis.timeMs / 1000).toFixed(2)} s` : '–'],
  ];
  return (
    <section className="thinking" aria-label="What the engine sees">
      <h2>What the engine sees</h2>
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <p>{analysis ? analysis.sanLine.slice(0, 8).join(' ') : 'Nothing yet. Opening moves come from a book.'}</p>
    </section>
  );
}
