// Plays the recordings one after another; a new text or the Control key stops the old one.
function createVoice() {
  let clips = {}, turn = 0, playing = null, queue = Promise.resolve();
  const ready = fetch('clips.json').then((r) => r.json()).then((x) => { clips = x; }).catch(() => {});
  async function speak(texts, speed, onStart, mine) {
    await ready;
    for (const text of texts) {
      if (mine !== turn) return;
      onStart(text);
      if (!clips[text]) continue;
      const bytes = Uint8Array.from(atob(clips[text]), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      playing = new Audio(url);
      playing.playbackRate = speed;
      await new Promise((done) => { playing.onended = playing.onerror = playing.onpause = done; playing.play().catch(done); });
      URL.revokeObjectURL(url);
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
