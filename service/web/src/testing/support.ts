import {
  FrequentQuestion,
  StaffTicket,
  SupportTicket,
  TicketSummary,
} from '../app/core/support/support.models';

/** Sample support service answers shared by the tests. */
export const TICKET: SupportTicket = {
  id: 't1',
  subject: 'Пристрій мовчить',
  status: 'answered',
  urgent: false,
  ownerId: 'u1',
  ownerName: 'Олена',
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T11:00:00Z',
  closedAt: null,
  helped: null,
  staff: null,
  messages: [
    {
      id: 'm1',
      authorName: 'Олена',
      fromStaff: false,
      mine: true,
      text: 'Після оновлення не говорить.',
      sentAt: '2026-12-10T10:00:00Z',
      internal: false,
      spoken: false,
    },
    {
      id: 'm2',
      authorName: 'Підтримка',
      fromStaff: true,
      mine: false,
      text: 'Перезапустіть, будь ласка.',
      sentAt: '2026-12-10T11:00:00Z',
      internal: false,
      spoken: false,
    },
  ],
};

export const SUMMARY: TicketSummary = {
  id: 't1',
  subject: 'Пристрій мовчить',
  status: 'answered',
  urgent: false,
  helped: null,
  ownerName: 'Олена',
  messageCount: 2,
  lastFromStaff: true,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T11:00:00Z',
};

/** The same ticket as the team sees it: nobody has taken it yet. */
export const STAFF_TICKET: SupportTicket = {
  ...TICKET,
  status: 'open',
  messages: [{ ...TICKET.messages[0], mine: false, spoken: true }],
  staff: {
    assigneeId: null,
    assigneeName: null,
    mine: false,
    adminQuestion: 'none',
    earlier: [{ ...SUMMARY, id: 't0', subject: 'Не заряджається', status: 'closed', helped: true }],
  },
};

export const STAFF_ROW: StaffTicket = {
  ticket: { ...SUMMARY, status: 'open', lastFromStaff: false },
  lastText: 'Після оновлення не говорить.',
  assigneeId: null,
  assigneeName: null,
  mine: false,
  adminQuestion: 'none',
};

export const QUESTION: FrequentQuestion = {
  id: 'q1',
  language: 'uk',
  question: 'Чому пристрій мовчить?',
  answer: 'Спершу перевірте гучність.',
};
