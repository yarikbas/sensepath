import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  FrequentQuestion,
  OpenTicket,
  SUPPORT_API,
  SupportTicket,
  TicketSummary,
} from './support.models';

/** Typed client of the support service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class SupportApi {
  private readonly http = inject(HttpClient);

  open(body: OpenTicket): Promise<SupportTicket> {
    return firstValueFrom(this.http.post<SupportTicket>(`${SUPPORT_API}/tickets`, body));
  }

  mine(): Promise<TicketSummary[]> {
    return firstValueFrom(this.http.get<TicketSummary[]>(`${SUPPORT_API}/tickets`));
  }

  get(id: string): Promise<SupportTicket> {
    return firstValueFrom(this.http.get<SupportTicket>(`${SUPPORT_API}/tickets/${id}`));
  }

  reply(id: string, text: string): Promise<SupportTicket> {
    return firstValueFrom(
      this.http.post<SupportTicket>(`${SUPPORT_API}/tickets/${id}/messages`, { text }),
    );
  }

  close(id: string): Promise<SupportTicket> {
    return firstValueFrom(this.http.post<SupportTicket>(`${SUPPORT_API}/tickets/${id}/close`, {}));
  }

  /** What the owner says after the end: did the answer help. */
  rate(id: string, helped: boolean): Promise<SupportTicket> {
    return firstValueFrom(
      this.http.post<SupportTicket>(`${SUPPORT_API}/tickets/${id}/helped`, { helped }),
    );
  }

  /** The voice of the message that was dictated. */
  async attach(id: string, messageId: string, sound: Blob): Promise<void> {
    await firstValueFrom(
      this.http.put(`${SUPPORT_API}/tickets/${id}/messages/${messageId}/recording`, sound, {
        headers: { 'Content-Type': sound.type },
      }),
    );
  }

  /** Frequent questions with their answers. */
  questions(language: string): Promise<FrequentQuestion[]> {
    return firstValueFrom(
      this.http.get<FrequentQuestion[]>(`${SUPPORT_API}/questions`, { params: { language } }),
    );
  }
}
