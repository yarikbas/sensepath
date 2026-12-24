/// <reference lib="webworker" />
import { InferenceSession, Tensor, env } from 'onnxruntime-web/wasm';
import { Pieces } from './pieces';
import type { VectorsAnswer, VectorsRequest } from './worker-phrase-vectors';

/** The model was trained with this word in front of every phrase. */
const PREFIX = 'query: ';
const FILES = `${self.location.origin}/voice`;

interface Model {
  pieces: Pieces;
  session: InferenceSession;
}

let model: Promise<Model> | null = null;

async function load(): Promise<Model> {
  env.wasm.wasmPaths = { wasm: `${FILES}/ort-wasm-simd-threaded.wasm` };
  // More threads need headers that would break the pictures of the storage; one is fast enough.
  env.wasm.numThreads = 1;
  const file = async (name: string) => {
    const response = await fetch(`${FILES}/${name}`);
    if (!response.ok) {
      throw new Error(`${name}: ${response.status}`);
    }
    return response;
  };
  const [vocabulary, weights] = await Promise.all([
    file('meaning-pieces.json').then((r) => r.json()),
    file('meaning.onnx').then((r) => r.arrayBuffer()),
  ]);
  const session = await InferenceSession.create(weights, { executionProviders: ['wasm'] });
  return { pieces: new Pieces(vocabulary), session };
}

async function vectorOf({ pieces, session }: Model, phrase: string): Promise<Float32Array> {
  const ids = pieces.idsOf(PREFIX + phrase);
  const row = (value: (id: number) => number) =>
    new Tensor('int64', BigInt64Array.from(ids.map((id) => BigInt(value(id)))), [1, ids.length]);
  const { last_hidden_state: output } = await session.run({
    input_ids: row((id) => id),
    attention_mask: row(() => 1),
    token_type_ids: row(() => 0),
  });
  const values = output.data as Float32Array;
  const size = output.dims[2];
  const sum = new Float32Array(size);
  values.forEach((value, i) => (sum[i % size] += value));
  const length = Math.hypot(...sum);
  return sum.map((value) => value / length);
}

async function answer({ id, phrases }: VectorsRequest): Promise<VectorsAnswer> {
  try {
    model ??= load();
    const loaded = await model;
    const vectors: Float32Array[] = [];
    for (const phrase of phrases) {
      vectors.push(await vectorOf(loaded, phrase));
    }
    return { id, vectors };
  } catch (error) {
    model = null;
    return { id, error: String(error) };
  }
}

/** One request after another: the model cannot run twice at the same time. */
let queue: Promise<void> = Promise.resolve();

addEventListener('message', ({ data }: MessageEvent<VectorsRequest>) => {
  queue = queue.then(async () => postMessage(await answer(data)));
});
