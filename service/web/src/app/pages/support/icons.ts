import type { IconName } from '../../core/ui/icons';
import type { TicketStatus } from '../../core/support/support.models';

export const TICKET_ICONS: Record<TicketStatus, IconName> = {
  open: 'wait',
  answered: 'reply',
  closed: 'yes',
};
