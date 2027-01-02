import { normalizeTranscript } from './voice-command-matcher';

/** What speech recognition is known to write instead of what was said, from the language file. */
export interface HeardRules {
  /** The whole phrase: "вчистити" is "очистити". */
  whole: Record<string, string>;
  /** Its first words: "натисне …" is "натисни …". */
  starts: Record<string, string>;
  /** Beginnings of words anywhere: "аккаунта" is "акаунта". */
  words: Record<string, string>;
}

/** Puts right what was heard wrong. Only for commands: a dictated text stays as it was heard. */
export function mendHeard(transcript: string, rules: HeardRules): string {
  const said = normalizeTranscript(transcript);
  if (Object.hasOwn(rules.whole, said)) {
    return rules.whole[said];
  }
  let text = transcript;
  for (const [wrong, right] of Object.entries(rules.words)) {
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${wrong}`, 'giu'), right);
  }
  const now = normalizeTranscript(text);
  const start = Object.keys(rules.starts)
    .sort((a, b) => b.length - a.length)
    .find((wrong) => now === wrong || now.startsWith(`${wrong} `));
  return start === undefined ? text : `${rules.starts[start]}${now.slice(start.length)}`;
}
