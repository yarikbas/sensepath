// Plays the recordings one after another; a new text or the Control key stops the old one.
function createVoice() {
  let clips = {}, turn = 0, playing = null;
  const ready = fetch('voice/clips.json').then((r) => r.json()).then((x) => { clips = x; }).catch(() => {});
  return {
    async say(texts, speed = 1, onStart = () => {}) {
      const mine = ++turn;
      playing?.pause();
      await ready;
      for (const text of texts) {
        if (mine !== turn) return;
        onStart(text);
        if (!clips[text]) continue;
        playing = new Audio(`voice/${clips[text]}.mp3`);
        playing.playbackRate = speed;
        await new Promise((done) => { playing.onended = playing.onerror = playing.onpause = done; playing.play().catch(done); });
        await new Promise((r) => setTimeout(r, 180 / speed));
      }
    },
    stop() { turn++; playing?.pause(); },
  };
}
