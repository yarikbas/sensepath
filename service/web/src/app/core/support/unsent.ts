import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';

const PREFIX = 'sensepath.unsent';

/**
 * Messages that a person has begun and not sent, by ticket: they are in the field again when the
 * ticket is opened, also after a reload or a session that has ended. They live as long as the tab.
 */
@Injectable({ providedIn: 'root' })
export class Unsent {
  private readonly auth = inject(AuthService);

  keep(ticket: string, text: string): void {
    if (!text.trim()) {
      this.forget(ticket);
      return;
    }
    try {
      sessionStorage.setItem(this.key(ticket), text);
    } catch {
      // Without storage the text is only in the field.
    }
  }

  forget(ticket: string): void {
    try {
      sessionStorage.removeItem(this.key(ticket));
    } catch {
      // Nothing was kept.
    }
  }

  of(ticket: string): string {
    try {
      return sessionStorage.getItem(this.key(ticket)) ?? '';
    } catch {
      return '';
    }
  }

  /** Somebody else may sign in on this computer. */
  private key(ticket: string): string {
    return `${PREFIX}:${this.auth.user()?.id}:${ticket}`;
  }
}
