// Plays the recordings one after another; a new text or the Control key stops the old one.
// The recordings come in parts, in the order in which they are needed.
function createVoice() {
  const json = (name) => fetch(`sound/${name}.json`).then((r) => r.json());
  const index = json('index').catch(() => ({})), parts = {};
  const part = (n) => (parts[n] ??= json(n).catch(() => { delete parts[n]; return {}; }));
  let turn = 0, playing = null, queue = Promise.resolve();
  index.then(async (all) => { for (const n of new Set(Object.values(all))) await part(n); });
  async function clip(text) {
    const n = (await index)[text];
    return n === undefined ? null : (await part(n))[text];
  }
  async function speak(texts, speed, onStart, mine) {
    for (const text of texts) {
      const sound = await clip(text);
      if (mine !== turn) return;
      onStart(text);
      if (!sound) continue;
      const bytes = Uint8Array.from(atob(sound), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      playing = new Audio(url);
      playing.playbackRate = speed;
      await new Promise((done) => { playing.onended = playing.onerror = playing.onpause = done; playing.play().catch(done); });
      URL.revokeObjectURL(url);
      if (mine !== turn) return;
      await new Promise((r) => setTimeout(r, 180 / speed));
    }
  }
  return {
    /** `after`: news waits until what is being said is finished. */
    say(texts, speed = 1, onStart = () => {}, after = false) {
      if (!after) { turn++; playing?.pause(); queue = Promise.resolve(); }
      const mine = turn;
      queue = queue.then(() => speak(texts, speed, onStart, mine));
      return queue;
    },
    stop() { turn++; playing?.pause(); },
  };
}
