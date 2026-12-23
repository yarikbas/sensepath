import { Provider } from '@angular/core';
import { NEVER } from 'rxjs';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../app/core/voice/speech';
import { FakeSpeech } from './speech';

/** For every test: a computer that can hear and speak but does neither. A test may replace both. */
const providers: Provider[] = [
  { provide: SPEECH_INPUT, useValue: { supported: true, listen: () => NEVER } },
  { provide: SPEECH_OUTPUT, useFactory: () => new FakeSpeech() },
];

export default providers;
