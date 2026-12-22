/** Mirrors the support service API (`service/support/src/SensePath.Support.Api/Endpoints`). */

export const SUPPORT_API = '/api/support';

/** open: waiting for support; answered: waiting for the user; closed. */
export type TicketStatus = 'open' | 'answered' | 'closed';

export const TICKET_STATUSES: readonly TicketStatus[] = ['open', 'answered', 'closed'];

export interface TicketMessage {
  id: string;
  authorName: string;
  fromStaff: boolean;
  mine: boolean;
  text: string;
  sentAt: string;
}

export interface SupportTicket {
  id: string;
  subject: string;
  status: TicketStatus;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  messages: TicketMessage[];
}

export interface TicketSummary {
  id: string;
  subject: string;
  status: TicketStatus;
  ownerName: string;
  messageCount: number;
  lastFromStaff: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OpenTicket {
  subject: string;
  text: string;
}

export interface SupportStats {
  open: number;
  answered: number;
  closed: number;
  total: number;
}

/** Limits enforced by the service, repeated here for the form. */
export const MAX_SUBJECT = 150;
export const MAX_TEXT = 4000;
