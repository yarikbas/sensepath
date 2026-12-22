import { SupportTicket, TicketSummary } from '../app/core/support/support.models';

/** Sample support service answers shared by the tests. */
export const TICKET: SupportTicket = {
  id: 't1',
  subject: 'Пристрій мовчить',
  status: 'answered',
  ownerId: 'u1',
  ownerName: 'Олена',
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T11:00:00Z',
  closedAt: null,
  messages: [
    {
      id: 'm1',
      authorName: 'Олена',
      fromStaff: false,
      mine: true,
      text: 'Після оновлення не говорить.',
      sentAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'm2',
      authorName: 'Підтримка',
      fromStaff: true,
      mine: false,
      text: 'Перезапустіть, будь ласка.',
      sentAt: '2026-12-10T11:00:00Z',
    },
  ],
};

export const SUMMARY: TicketSummary = {
  id: 't1',
  subject: 'Пристрій мовчить',
  status: 'answered',
  ownerName: 'Олена',
  messageCount: 2,
  lastFromStaff: true,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T11:00:00Z',
};
