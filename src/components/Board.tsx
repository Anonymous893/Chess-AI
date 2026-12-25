import type { Chess, Color, Move, PieceSymbol, Square } from 'chess.js';
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { PIECE_NAMES, pieceImage } from './pieces';

interface Props {
  chess: Chess;
  orientation: Color;
  /** The colour that may be moved now, or null when the board is only for looking. */
  movable: Color | null;
  hint: { from: string; to: string } | null;
  onMove: (uci: string) => void;
}

interface Drag {
  from: Square;
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  wasSelected: boolean;
}

const PROMOTIONS: PieceSymbol[] = ['q', 'n', 'r', 'b'];

export function Board({ chess, orientation, movable, hint, onMove }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Square | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [cursor, setCursor] = useState<Square>(orientation === 'w' ? 'e2' : 'e7');
  /** The move just made by dragging, which must not slide into place a second time. */
  const dropped = useRef('');

  const fen = chess.fen();
  useEffect(() => {
    setSelected(null);
    setDrag(null);
    setPromotion(null);
  }, [fen, movable]);

  const history = chess.history({ verbose: true });
  const last = history.at(-1);
  const targets = selected && movable ? chess.moves({ square: selected, verbose: true }) : [];
  const checked = chess.inCheck() ? chess.findPiece({ type: 'k', color: chess.turn() })[0] : null;

  const column = (square: string) => {
    const file = square.charCodeAt(0) - 97;
    return orientation === 'w' ? file : 7 - file;
  };
  const row = (square: string) => (orientation === 'w' ? 8 - Number(square[1]) : Number(square[1]) - 1);
  const squareAt = (col: number, r: number) =>
    (orientation === 'w' ? 'abcdefgh'[col] + (8 - r) : 'abcdefgh'[7 - col] + (r + 1)) as Square;

  function squareUnder(x: number, y: number): Square | null {
    const box = boardRef.current!.getBoundingClientRect();
    const col = Math.floor(((x - box.left) / box.width) * 8);
    const r = Math.floor(((y - box.top) / box.height) * 8);
    return col >= 0 && col < 8 && r >= 0 && r < 8 ? squareAt(col, r) : null;
  }

  const isMovable = (square: Square) => movable !== null && chess.get(square)?.color === movable;

  /** Plays the move if it is legal, asking for the piece first when a pawn promotes. */
  function tryMove(from: Square, to: Square, byDrag = false): boolean {
    const move = chess.moves({ square: from, verbose: true }).find((m) => m.to === to);
    if (!move) return false;
    if (move.promotion) {
      setPromotion({ from, to });
    } else {
      dropped.current = byDrag ? from + to : '';
      onMove(from + to);
    }
    return true;
  }

  /** Clicking: choose a piece, then its destination. */
  function choose(square: Square): void {
    setCursor(square);
    if (selected && tryMove(selected, square)) return;
    setSelected(isMovable(square) && square !== selected ? square : null);
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !movable || promotion) return;
    const square = squareUnder(event.clientX, event.clientY);
    if (!square) return;
    if (!isMovable(square)) return choose(square);
    setCursor(square);
    setSelected(square);
    boardRef.current!.setPointerCapture(event.pointerId);
    setDrag({
      from: square, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      dx: 0, dy: 0, wasSelected: selected === square,
    });
  }

  function onPointerMove(event: PointerEvent): void {
    if (drag?.pointerId !== event.pointerId) return;
    setDrag({ ...drag, dx: event.clientX - drag.startX, dy: event.clientY - drag.startY });
  }

  function onPointerUp(event: PointerEvent): void {
    if (drag?.pointerId !== event.pointerId) return;
    const target = squareUnder(event.clientX, event.clientY);
    setDrag(null);
    if (target === drag.from) {
      if (drag.wasSelected) setSelected(null);
    } else if (target) {
      tryMove(drag.from, target, true);
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (event.key === 'Escape') {
      setSelected(null);
      setPromotion(null);
    }
    if (!step || promotion) return;
    event.preventDefault();
    event.stopPropagation();
    const clamp = (n: number) => Math.min(7, Math.max(0, n));
    const next = squareAt(clamp(column(cursor) + step[0]), clamp(row(cursor) + step[1]));
    setCursor(next);
    boardRef.current!.querySelector<HTMLElement>(`[data-square=${next}]`)?.focus();
  }

  const hovered = drag && squareUnder(drag.startX + drag.dx, drag.startY + drag.dy);

  return (
    <div className="board" ref={boardRef} role="group" aria-label="Chess board"
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
      onPointerCancel={() => setDrag(null)} onKeyDown={onKeyDown}>
      {Array.from({ length: 64 }, (_, i) => {
        const col = i % 8, r = i >> 3;
        const square = squareAt(col, r);
        const piece = chess.get(square);
        const target = targets.find((m) => m.to === square);
        const classes = [
          'square', (col + r) % 2 ? 'dark' : 'light',
          (square === last?.from || square === last?.to) && 'last',
          square === selected && 'selected',
          square === checked && 'checked',
          (square === hint?.from || square === hint?.to) && 'hinted',
          target && (piece || target.isEnPassant() ? 'capture' : 'target'),
          target && square === hovered && 'hovered',
          isMovable(square) && 'grabbable',
        ].filter(Boolean).join(' ');
        return (
          <button key={square} type="button" className={classes} data-square={square}
            tabIndex={square === cursor ? 0 : -1}
            aria-label={`${square}, ${piece ? `${piece.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[piece.type]}` : 'empty'}${target ? ', legal move' : ''}`}
            aria-pressed={square === selected}
            // Pointer clicks are handled above. A click without a pointer comes from the keyboard.
            onClick={(event) => event.detail === 0 && choose(square)}>
            {col === 0 && <span className="rank" aria-hidden>{square[1]}</span>}
            {r === 7 && <span className="file" aria-hidden>{square[0]}</span>}
          </button>
        );
      })}

      {chess.board().flat().map((piece) => {
        if (!piece) return null;
        const { square } = piece;
        const from = drag?.from === square ? null : slideFrom(last, square, dropped.current);
        const style: CSSProperties & Record<`--${string}`, number> = {
          left: `${column(square) * 12.5}%`,
          top: `${row(square) * 12.5}%`,
          ...(drag?.from === square && { transform: `translate(${drag.dx}px, ${drag.dy}px) scale(1.12)` }),
          ...(from && { '--dx': column(from) - column(square), '--dy': row(from) - row(square) }),
        };
        const classes = `piece${from ? ' sliding' : ''}${drag?.from === square ? ' dragging' : ''}`;
        // Including the move count in a moved piece's key restarts its slide animation.
        return (
          <img key={from ? `${square}-${history.length}` : square} className={classes} style={style}
            src={pieceImage(piece.color, piece.type)} alt="" draggable={false} />
        );
      })}

      {promotion && (
        <div className="promotion" onPointerDown={(event) => event.stopPropagation()}>
          <p id="promotion-title">Promote to</p>
          <div role="group" aria-labelledby="promotion-title">
            {PROMOTIONS.map((type, i) => (
              <button key={type} type="button" autoFocus={i === 0} aria-label={PIECE_NAMES[type]}
                onClick={() => {
                  dropped.current = promotion.from + promotion.to;
                  onMove(promotion.from + promotion.to + type);
                }}>
                <img src={pieceImage(movable ?? 'w', type)} alt="" />
              </button>
            ))}
          </div>
          <button type="button" className="quiet" onClick={() => setPromotion(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

/** Where the piece now on `square` came from in the last move, or null if it did not just move. */
function slideFrom(last: Move | undefined, square: Square, dropped: string): Square | null {
  if (!last) return null;
  if (last.to === square) return last.from + last.to === dropped ? null : last.from;
  const rank = last.from[1];
  if (last.isKingsideCastle() && square === `f${rank}`) return `h${rank}` as Square;
  if (last.isQueensideCastle() && square === `d${rank}`) return `a${rank}` as Square;
  return null;
}
