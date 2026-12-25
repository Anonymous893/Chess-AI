import type { SearchInfo } from '../engine/search';
import type { SearchRequest, WorkerReply } from '../engine/worker';

/** Runs the engine in a Web Worker, one search at a time, so the page never freezes. */
export class EngineClient {
  private worker: Worker | null = null;
  private busy = false;

  search(
    request: SearchRequest,
    handlers: { onProgress?: (info: SearchInfo) => void; onDone: (info: SearchInfo) => void; onError: () => void },
  ): void {
    this.cancel();
    this.worker ??= new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'module' });
    this.busy = true;
    this.worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.type === 'progress') return handlers.onProgress?.(data.info);
      this.busy = false;
      handlers.onDone(data.info);
    };
    this.worker.onerror = () => {
      this.cancel();
      handlers.onError();
    };
    this.worker.postMessage(request);
  }

  /** Abandons the current search. An idle worker is kept, because its memory speeds up the next search. */
  cancel(): void {
    if (!this.busy) return;
    this.worker?.terminate();
    this.worker = null;
    this.busy = false;
  }
}
