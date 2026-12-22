import { SpeechOutput } from '../app/core/voice/speech';

/** Remembers what was said; a phrase lasts until `finish` or, with `instant`, no time at all. */
export class FakeSpeech implements SpeechOutput {
  supported = true;
  voices = true;
  instant = false;
  said: string[] = [];
  langs: string[] = [];
  cancelled = 0;
  private done: () => void = () => undefined;

  speak(text: string, lang: string): Promise<void> {
    this.said.push(text);
    this.langs.push(lang);
    return this.instant ? Promise.resolve() : new Promise((r) => (this.done = r));
  }

  async finish(): Promise<void> {
    this.done();
    await new Promise((r) => setTimeout(r));
  }

  cancel(): void {
    this.cancelled++;
  }

  isSpeaking(): boolean {
    return false;
  }

  async hasVoice(): Promise<boolean> {
    return this.voices;
  }
}
