import { Engine, type SearchInfo } from './search';

export interface SearchRequest {
  fen: string;
  moves: string[];
  maxDepth: number;
  maxTimeMs: number;
  randomness?: number;
}
export type WorkerReply = { type: 'progress' | 'done'; info: SearchInfo };

const engine = new Engine();

self.onmessage = ({ data }: MessageEvent<SearchRequest>) => {
  const reply = (message: WorkerReply) => self.postMessage(message);
  const { fen, moves, ...options } = data;
  const info = engine.search(fen, moves, { ...options, onProgress: (progress) => reply({ type: 'progress', info: progress }) });
  reply({ type: 'done', info });
};
