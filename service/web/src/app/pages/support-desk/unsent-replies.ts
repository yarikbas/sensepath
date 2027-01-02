import { Injectable, inject } from '@angular/core';
import { AuthService } from '../../core/auth/auth.service';

/**
 * Replies that support has begun and not sent, by ticket: they are in the field again when the
 * ticket is opened. They live as long as the page of the browser.
 */
@Injectable({ providedIn: 'root' })
export class UnsentReplies {
  private readonly auth = inject(AuthService);
  private readonly replies = new Map<string, string>();

  keep(ticket: string, text: string): void {
    if (text.trim()) {
      this.replies.set(this.key(ticket), text);
    } else {
      this.forget(ticket);
    }
  }

  forget(ticket: string): void {
    this.replies.delete(this.key(ticket));
  }

  of(ticket: string): string {
    return this.replies.get(this.key(ticket)) ?? '';
  }

  /** Somebody else may sign in on this computer. */
  private key(ticket: string): string {
    return `${this.auth.user()?.id}:${ticket}`;
  }
}
