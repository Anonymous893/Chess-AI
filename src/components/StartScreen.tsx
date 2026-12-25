import { useState } from 'react';
import hall from '../assets/hall.jpeg';
import { LEVELS } from '../game/levels';
import { pieceImage } from './pieces';

export type Side = 'w' | 'b' | 'random';
const SIDES: { value: Side; label: string }[] = [
  { value: 'w', label: 'White' },
  { value: 'random', label: 'Random' },
  { value: 'b', label: 'Black' },
];

interface Props {
  level: number;
  canContinue: boolean;
  onContinue: () => void;
  onStart: (side: Side, level: number) => void;
}

export function StartScreen({ level: initialLevel, canContinue, onContinue, onStart }: Props) {
  const [side, setSide] = useState<Side>('w');
  const [level, setLevel] = useState(initialLevel);

  return (
    <main className="start">
      <div className="hall" style={{ backgroundImage: `url(${hall})` }} />
      <form onSubmit={(event) => { event.preventDefault(); onStart(side, level); }}>
        <h1>Chess AI</h1>
        <p>Take a seat. The computer is ready when you are.</p>

        <fieldset className="sides">
          <legend>Your side</legend>
          {SIDES.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name="side" checked={side === value} onChange={() => setSide(value)} />
              <span className="kings">
                {value !== 'b' && <img src={pieceImage('w', 'k')} alt="" />}
                {value !== 'w' && <img src={pieceImage('b', 'k')} alt="" />}
              </span>
              {label}
            </label>
          ))}
        </fieldset>

        <fieldset className="levels">
          <legend>Opponent</legend>
          {LEVELS.map(({ name, description }, i) => (
            <label key={name}>
              <input type="radio" name="level" checked={level === i} onChange={() => setLevel(i)} />
              <strong>{name}</strong>
              <span>{description}</span>
            </label>
          ))}
        </fieldset>

        <div className="actions">
          <button type="submit" className="primary">Start game</button>
          {canContinue && <button type="button" onClick={onContinue}>Continue last game</button>}
        </div>
      </form>
    </main>
  );
}
