import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { TimeoutError, firstValueFrom, timeout } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { LiveVoice } from './recorded-speech';

const URL = '/api/speech/say';
/** Silence in the middle of a phrase is worse than a name left out. */
const PATIENCE_MS = 5_000;
const REST_MS = 60_000;
/** The voice is being loaded: that takes seconds. */
const LOADING_REST_MS = 10_000;

/** These words cannot be said, or the voice is busy; the next words may be fine. */
const ONLY_NOW = [400, 429];

/** Adapter: our speech service has the voice of the recordings. Only for people who are signed in. */
@Injectable({ providedIn: 'root' })
export class ServerVoice implements LiveVoice {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private restsUntil = 0;
  /** One slow answer happens; a second one in a row means that the server cannot keep up. */
  private slow = 0;

  async say(text: string): Promise<ArrayBuffer | null> {
    if (this.auth.accessToken() === null || Date.now() < this.restsUntil) {
      return null;
    }
    const asked = this.http.post(URL, { text }, { responseType: 'arraybuffer' });
    try {
      const sound = await firstValueFrom(asked.pipe(timeout(PATIENCE_MS)));
      this.slow = 0;
      return sound;
    } catch (error) {
      const passing =
        (error instanceof HttpErrorResponse && ONLY_NOW.includes(error.status)) ||
        (error instanceof TimeoutError && ++this.slow < 2);
      if (!passing) {
        const isLoading = error instanceof HttpErrorResponse && error.status === 503;
        this.restsUntil = Date.now() + (isLoading ? LOADING_REST_MS : REST_MS);
      }
      return null;
    }
  }
}
