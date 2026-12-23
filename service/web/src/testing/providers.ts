import { Provider } from '@angular/core';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../app/core/voice/speech';
import { FakeMicrophone, FakeSpeech } from './speech';

/** For every test: a computer that can hear and speak but does neither. A test may replace both. */
const providers: Provider[] = [
  { provide: SPEECH_INPUT, useFactory: () => new FakeMicrophone() },
  { provide: SPEECH_OUTPUT, useFactory: () => new FakeSpeech() },
];

export default providers;
