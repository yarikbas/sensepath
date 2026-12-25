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

  /** Frequent questions with their answers. */
  questions(language: string): Promise<FrequentQuestion[]> {
    return firstValueFrom(
      this.http.get<FrequentQuestion[]>(`${SUPPORT_API}/questions`, { params: { language } }),
    );
  }
}
