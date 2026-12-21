import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  OpenTicket,
  SUPPORT_API,
  SupportStats,
  SupportTicket,
  TicketStatus,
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

  /** Staff only: tickets oldest-waiting first; all states when `status` is null. */
  queue(status: TicketStatus | null): Promise<TicketSummary[]> {
    const params = status ? new HttpParams().set('status', status) : undefined;
    return firstValueFrom(
      this.http.get<TicketSummary[]>(`${SUPPORT_API}/staff/tickets`, { params }),
    );
  }

  stats(): Promise<SupportStats> {
    return firstValueFrom(this.http.get<SupportStats>(`${SUPPORT_API}/staff/stats`));
  }
}
