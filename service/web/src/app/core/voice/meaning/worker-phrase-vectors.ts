import { PhraseVectors } from './phrase-vectors';

export interface VectorsRequest {
  id: number;
  phrases: readonly string[];
}

export type VectorsAnswer = { id: number; vectors: Float32Array[] } | { id: number; error: string };

/** The part of the worker this adapter needs, so tests can stand in for it. */
export type VectorsWorker = Pick<Worker, 'postMessage' | 'addEventListener'>;

interface Waiting {
  resolve: (vectors: Float32Array[]) => void;
  reject: (error: Error) => void;
}

/**
 * multilingual-e5-small with the pieces of Ukrainian words only (tools/meaning-model.py). It runs in
 * a worker of this browser; what a person says stays there.
 */
export class WorkerPhraseVectors implements PhraseVectors {
  private worker: VectorsWorker | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private last = 0;

  constructor(
    private readonly create: () => VectorsWorker,
    private readonly savesTraffic: () => boolean,
  ) {}

  supports(lang: string): boolean {
    return lang === 'uk' && !this.savesTraffic();
  }

  of(phrases: readonly string[]): Promise<Float32Array[]> {
    return new Promise((resolve, reject) => {
      const id = ++this.last;
      this.waiting.set(id, { resolve, reject });
      this.started().postMessage({ id, phrases } satisfies VectorsRequest);
    });
  }

  private started(): VectorsWorker {
    if (this.worker) {
      return this.worker;
    }
    const worker = this.create();
    worker.addEventListener('message', (event) => {
      const answer = (event as MessageEvent<VectorsAnswer>).data;
      const waiting = this.waiting.get(answer.id);
      this.waiting.delete(answer.id);
      if ('error' in answer) {
        waiting?.reject(new Error(answer.error));
      } else {
        waiting?.resolve(answer.vectors);
      }
    });
    // The worker itself could not be started.
    worker.addEventListener('error', () => {
      this.worker = null;
      this.waiting.forEach(({ reject }) => reject(new Error('The worker has failed')));
      this.waiting.clear();
    });
    this.worker = worker;
    return worker;
  }
}

export function browserPhraseVectors(window: Window): WorkerPhraseVectors {
  const { connection } = window.navigator as Navigator & { connection?: { saveData?: boolean } };
  return new WorkerPhraseVectors(
    () => new Worker(new URL('./meaning.worker', import.meta.url), { type: 'module' }),
    () => connection?.saveData === true,
  );
}
