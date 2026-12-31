import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** What the words of a letter are good for: the identity service refuses them for anything else. */
export type LetterPurpose = 'login' | 'password' | 'deletion';

/** A letter with the spoken password that this browser has asked for. */
export interface SentLetter {
  /** Stays in this browser: without it the words from the letter open nothing. */
  codeId: string;
  email: string;
  sentAt: number;
  /** The account was made with this letter, so there is one. Else a letter may have gone to nobody. */
  isNew?: boolean;
  purpose?: LetterPurpose;
}

const KEY = 'sensepath.letter';
/** The words are valid this long (`Auth:CodeLifetime` of the identity service). */
export const LETTER_MINUTES = 15;

/**
 * Remembers the last letter, so that a person can go to the mailbox, close the tab and still finish
 * on this device.
 */
@Injectable({ providedIn: 'root' })
export class Letter {
  private readonly last = signal(load());
  readonly sent = this.last.asReadonly();
  private readonly ranOut = signal(false);
  /** The words ran out while the page was open: it says so instead of going on waiting for them. */
  readonly expired = this.ranOut.asReadonly();
  private expiry: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.watch(this.last());
    inject(DestroyRef).onDestroy(() => clearTimeout(this.expiry));
  }

  keep(codeId: string, email: string, isNew = false, purpose: LetterPurpose = 'password'): void {
    const letter = { codeId, email, sentAt: Date.now(), isNew, purpose };
    this.last.set(letter);
    this.ranOut.set(false);
    this.watch(letter);
    try {
      localStorage.setItem(KEY, JSON.stringify(letter));
    } catch {
      // Storage may be blocked (private mode); the letter is then known until a reload.
    }
  }

  forget(): void {
    clearTimeout(this.expiry);
    this.ranOut.set(false);
    this.last.set(null);
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was stored then.
    }
  }

  private watch(letter: SentLetter | null): void {
    clearTimeout(this.expiry);
    if (letter) {
      const left = letter.sentAt + LETTER_MINUTES * 60_000 - Date.now();
      this.expiry = setTimeout(() => this.runOut(), left);
    }
  }

  private runOut(): void {
    // Another tab may have asked for a newer letter meanwhile: its words still work in this browser.
    const newer = load();
    if (newer) {
      this.last.set(newer);
      this.watch(newer);
    } else {
      this.forget();
      this.ranOut.set(true);
    }
  }
}

function load(): SentLetter | null {
  try {
    const letter = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SentLetter | null;
    return letter && Date.now() - letter.sentAt < LETTER_MINUTES * 60_000 ? letter : null;
  } catch {
    return null;
  }
}
