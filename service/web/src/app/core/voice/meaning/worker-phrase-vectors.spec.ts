import { VectorsRequest, WorkerPhraseVectors } from './worker-phrase-vectors';

class FakeWorker extends EventTarget {
  asked: VectorsRequest[] = [];
  postMessage(request: VectorsRequest): void {
    this.asked.push(request);
  }
  say(data: unknown): void {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

describe('WorkerPhraseVectors', () => {
  let workers: FakeWorker[];
  let saves: boolean;
  let vectors: WorkerPhraseVectors;

  beforeEach(() => {
    workers = [];
    saves = false;
    vectors = new WorkerPhraseVectors(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker as unknown as Worker;
      },
      () => saves,
    );
  });

  it('knows Ukrainian and does not spend the traffic of those who save it', () => {
    expect(vectors.supports('uk')).toBe(true);
    expect(vectors.supports('en')).toBe(false);
    saves = true;
    expect(vectors.supports('uk')).toBe(false);
  });

  it('starts one worker, only when it is needed, and gives each request its own answer', async () => {
    expect(workers).toHaveLength(0);
    const first = vectors.of(['а']);
    const second = vectors.of(['б']);
    expect(workers).toHaveLength(1);
    const [one, two] = workers[0].asked;
    workers[0].say({ id: two.id, vectors: ['two'] });
    workers[0].say({ id: one.id, vectors: ['one'] });
    expect(await first).toEqual(['one']);
    expect(await second).toEqual(['two']);
  });

  it('tells when the model could not be loaded', async () => {
    const failed = vectors.of(['а']);
    workers[0].say({ id: workers[0].asked[0].id, error: '404' });
    await expect(failed).rejects.toThrow('404');
  });

  it('starts a new worker after the old one has failed', async () => {
    const failed = vectors.of(['а']);
    workers[0].dispatchEvent(new Event('error'));
    await expect(failed).rejects.toThrow();
    void vectors.of(['а']);
    expect(workers).toHaveLength(2);
  });
});
