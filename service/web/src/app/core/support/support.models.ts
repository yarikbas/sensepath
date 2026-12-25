/** Mirrors the support service API (`service/support/src/SensePath.Support.Api/Endpoints`). */

export const SUPPORT_API = '/api/support';

/** open: waiting for support; answered: waiting for the user; closed. */
export type TicketStatus = 'open' | 'answered' | 'closed';

export interface TicketMessage {
  id: string;
  authorName: string;
  fromStaff: boolean;
  mine: boolean;
  text: string;
  sentAt: string;
  /** A note of the support team; the owner of the ticket never gets it. */
  internal: boolean;
  /** It was spoken, and the sound can be listened to. */
  spoken: boolean;
}

export interface SupportTicket {
  id: string;
  subject: string;
  status: TicketStatus;
  /** The device does not work at all. */
  urgent: boolean;
  ownerId: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** What the owner said after the end; null until they do. */
  helped: boolean | null;
  messages: TicketMessage[];
  /** Only for the team. */
  staff: StaffView | null;
}

export interface TicketSummary {
  id: string;
  subject: string;
  status: TicketStatus;
  urgent: boolean;
  ownerName: string;
  messageCount: number;
  lastFromStaff: boolean;
  createdAt: string;
  updatedAt: string;
  helped: boolean | null;
}

export interface OpenTicket {
  subject: string;
  text: string;
  urgent?: boolean;
}

export interface SupportStats {
  open: number;
  answered: number;
  closed: number;
  total: number;
  urgent: number;
  waitingForAdmin: number;
  helped: number;
  notHelped: number;
}

export type AdminQuestion = 'none' | 'waiting' | 'answered';

export interface StaffView {
  assigneeId: string | null;
  assigneeName: string | null;
  mine: boolean;
  adminQuestion: AdminQuestion;
  /** What the same person asked before. */
  earlier: TicketSummary[];
}

/** A row of the team's list. */
export interface StaffTicket {
  ticket: TicketSummary;
  lastText: string;
  assigneeId: string | null;
  assigneeName: string | null;
  mine: boolean;
  adminQuestion: AdminQuestion;
}

export interface StaffTicketPage {
  items: StaffTicket[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Colleague {
  id: string;
  name: string;
}

export interface FrequentQuestion {
  id: string;
  language: string;
  question: string;
  answer: string;
}

export interface QuickReply {
  id: string;
  title: string;
  text: string;
}

/** What the devices service tells support about a person: no items, photos or settings. */
export interface PersonDevices {
  devices: { name: string; pairedAt: string; lastSeenAt: string | null; newest: boolean }[];
  configuration: { name: string; status: string; requestedAt: string } | null;
}

/** Limits enforced by the service, repeated here for the form. */
export const MAX_SUBJECT = 150;
export const MAX_TEXT = 4000;
export const MAX_QUESTION = 200;
export const MAX_TITLE = 100;
