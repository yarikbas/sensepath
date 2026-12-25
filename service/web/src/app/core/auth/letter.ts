import { Injectable, signal } from '@angular/core';

/** A letter with the spoken password that this browser has asked for. */
export interface SentLetter {
  /** Stays in this browser: without it the words from the letter open nothing. */
  codeId: string;
  email: string;
  sentAt: number;
  /** The account was made with this letter, so there is one. Else a letter may have gone to nobody. */
  isNew?: boolean;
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

  keep(codeId: string, email: string, isNew = false): void {
    const letter = { codeId, email, sentAt: Date.now(), isNew };
    this.last.set(letter);
    try {
      localStorage.setItem(KEY, JSON.stringify(letter));
    } catch {
      // Storage may be blocked (private mode); the letter is then known until a reload.
    }
  }

  forget(): void {
    this.last.set(null);
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Nothing was stored then.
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
