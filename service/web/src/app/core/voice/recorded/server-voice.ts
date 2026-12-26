import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { LiveVoice } from './recorded-speech';

const URL = '/api/speech/say';
/** Silence in the middle of a phrase is worse than a name left out. */
const PATIENCE_MS = 5_000;
const REST_MS = 60_000;

/** These words cannot be said, or the voice is busy; the next words may be fine. */
const ONLY_NOW = [400, 429];

/** Adapter: our speech service has the voice of the recordings. Only for people who are signed in. */
@Injectable({ providedIn: 'root' })
export class ServerVoice implements LiveVoice {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private restsUntil = 0;

  async say(text: string): Promise<ArrayBuffer | null> {
    if (this.auth.accessToken() === null || Date.now() < this.restsUntil) {
      return null;
    }
    const asked = this.http.post(URL, { text }, { responseType: 'arraybuffer' });
    try {
      return await firstValueFrom(asked.pipe(timeout(PATIENCE_MS)));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && ONLY_NOW.includes(error.status))) {
        this.restsUntil = Date.now() + REST_MS;
      }
      return null;
    }
  }
}
