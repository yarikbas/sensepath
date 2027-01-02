import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { normalizeTranscript } from '../voice/voice-command-matcher';

/** What a person asks to do with a thing by voice. */
export type ThingAction = 'ask' | 'add' | 'remove';

export interface ThingCommand {
  what: ThingAction;
  /** Empty when only the action was said: "додай" after the answer about a thing. */
  name: string;
}

/** Understands "чи є парасоля", "додай парасолю" and "прибери парасолю" (`things.voice`). */
@Injectable({ providedIn: 'root' })
export class ThingCommands {
  private readonly i18n = inject(TranslocoService);

  listRequested(transcript: string): boolean {
    return this.matches('listCommands', transcript);
  }

  continueRequested(transcript: string): boolean {
    return this.matches('continueCommands', transcript);
  }

  saveRequested(transcript: string): boolean {
    return this.matches('saveCommands', transcript);
  }

  private matches(key: string, transcript: string): boolean {
    const phrases = this.i18n.translateObject('configuration.' + key) as string[];
    const said = normalizeTranscript(transcript);
    return phrases.some((phrase) => normalizeTranscript(phrase) === said);
  }

  of(transcript: string): ThingCommand | null {
    const said = normalizeTranscript(transcript);
    const phrases = this.i18n.translateObject('things.voice') as Record<ThingAction, string[]>;
    const [found] = (Object.keys(phrases) as ThingAction[])
      .flatMap((what) => phrases[what].map((start) => ({ what, start })))
      .filter(({ start }) => said === start || said.startsWith(`${start} `))
      .sort((a, b) => b.start.length - a.start.length);
    return found ? { what: found.what, name: said.slice(found.start.length).trim() } : null;
  }
}
