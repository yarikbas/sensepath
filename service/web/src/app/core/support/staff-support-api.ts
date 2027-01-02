import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Colleague,
  FrequentQuestion,
  PersonDevices,
  QuickReply,
  SUPPORT_API,
  StaffTicket,
  StaffTicketPage,
  SupportStats,
  SupportTicket,
} from './support.models';

const STAFF = `${SUPPORT_API}/staff`;

/** What the support team does with tickets, and what it keeps ready: questions and replies. */
@Injectable({ providedIn: 'root' })
export class StaffSupportApi {
  private readonly http = inject(HttpClient);

  stats(): Promise<SupportStats> {
    return firstValueFrom(this.http.get<SupportStats>(`${STAFF}/stats`));
  }

  /** Urgent first, then those that wait longest. */
  waiting(): Promise<StaffTicket[]> {
    return firstValueFrom(this.http.get<StaffTicket[]>(`${STAFF}/tickets`));
  }

  /** Admins only: what support asked them about. */
  forAdmin(): Promise<StaffTicket[]> {
    return firstValueFrom(this.http.get<StaffTicket[]>(`${STAFF}/tickets/for-admin`));
  }

  history(query: { everybody: boolean; search: string; page: number }): Promise<StaffTicketPage> {
    const params = new HttpParams({ fromObject: query });
    return firstValueFrom(this.http.get<StaffTicketPage>(`${STAFF}/tickets/history`, { params }));
  }

  take(id: string): Promise<SupportTicket> {
    return this.change(id, 'take', {});
  }

  /** To a colleague, or with null back to everybody. */
  handOver(id: string, to: string | null): Promise<SupportTicket> {
    return this.change(id, 'hand-over', { to });
  }

  markUrgent(id: string, urgent: boolean): Promise<SupportTicket> {
    return this.change(id, 'urgent', { urgent });
  }

  askAdmin(id: string, text: string): Promise<SupportTicket> {
    return this.change(id, 'ask-admin', { text });
  }

  note(id: string, text: string): Promise<SupportTicket> {
    return this.change(id, 'notes', { text });
  }

  colleagues(): Promise<Colleague[]> {
    return firstValueFrom(this.http.get<Colleague[]>(`${STAFF}/colleagues`));
  }

  /** The sound of a spoken message. It needs the access token, so no plain link can play it. */
  recording(id: string, messageId: string): Promise<Blob> {
    return firstValueFrom(
      this.http.get(`${SUPPORT_API}/tickets/${id}/messages/${messageId}/recording`, {
        responseType: 'blob',
      }),
    );
  }

  person(id: string): Promise<PersonDevices> {
    return firstValueFrom(this.http.get<PersonDevices>(`/api/devices/support/people/${id}`));
  }

  addQuestion(body: Omit<FrequentQuestion, 'id'>): Promise<FrequentQuestion> {
    return firstValueFrom(this.http.post<FrequentQuestion>(`${STAFF}/questions`, body));
  }

  changeQuestion({ id, ...body }: FrequentQuestion): Promise<FrequentQuestion> {
    return firstValueFrom(this.http.put<FrequentQuestion>(`${STAFF}/questions/${id}`, body));
  }

  async removeQuestion(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${STAFF}/questions/${id}`));
  }

  quickReplies(): Promise<QuickReply[]> {
    return firstValueFrom(this.http.get<QuickReply[]>(`${STAFF}/quick-replies`));
  }

  addQuickReply(body: Omit<QuickReply, 'id'>): Promise<QuickReply> {
    return firstValueFrom(this.http.post<QuickReply>(`${STAFF}/quick-replies`, body));
  }

  changeQuickReply({ id, ...body }: QuickReply): Promise<QuickReply> {
    return firstValueFrom(this.http.put<QuickReply>(`${STAFF}/quick-replies/${id}`, body));
  }

  async removeQuickReply(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${STAFF}/quick-replies/${id}`));
  }

  private change(id: string, what: string, body: object): Promise<SupportTicket> {
    return firstValueFrom(this.http.post<SupportTicket>(`${STAFF}/tickets/${id}/${what}`, body));
  }
}
