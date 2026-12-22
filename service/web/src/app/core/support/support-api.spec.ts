import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SupportApi } from './support-api';
import { supportErrorKey } from './support-errors';
import { SUMMARY, TICKET } from '../../../testing/support';

describe('SupportApi', () => {
  let api: SupportApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(SupportApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('opens a ticket and lists mine', async () => {
    const opened = api.open({ subject: 'S', text: 'T' });
    const req = http.expectOne('/api/support/tickets');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ subject: 'S', text: 'T' });
    req.flush(TICKET);
    expect((await opened).id).toBe('t1');

    const mine = api.mine();
    http.expectOne('/api/support/tickets').flush([SUMMARY]);
    expect(await mine).toEqual([SUMMARY]);
  });

  it('replies, closes and reads one ticket', async () => {
    const replied = api.reply('t1', 'ok');
    const req = http.expectOne('/api/support/tickets/t1/messages');
    expect(req.request.body).toEqual({ text: 'ok' });
    req.flush(TICKET);
    await replied;

    const closed = api.close('t1');
    http.expectOne('/api/support/tickets/t1/close').flush({ ...TICKET, status: 'closed' });
    expect((await closed).status).toBe('closed');

    const got = api.get('t1');
    http.expectOne('/api/support/tickets/t1').flush(TICKET);
    expect((await got).messages.length).toBe(2);
  });

  it('reads the staff queue by status and the stats', async () => {
    const queue = api.queue('open');
    http.expectOne('/api/support/staff/tickets?status=open').flush([SUMMARY]);
    expect(await queue).toEqual([SUMMARY]);

    const all = api.queue(null);
    http.expectOne('/api/support/staff/tickets').flush([]);
    await all;

    const stats = api.stats();
    http.expectOne('/api/support/staff/stats').flush({ open: 1, answered: 2, closed: 3, total: 6 });
    expect((await stats).total).toBe(6);
  });

  it('turns known problem codes into their own texts', () => {
    const error = (status: number, code?: string) =>
      new HttpErrorResponse({ status, error: code ? { code } : null });
    expect(supportErrorKey(error(400, 'InvalidSubject'))).toBe('supportErrors.InvalidSubject');
    expect(supportErrorKey(error(409, 'TicketClosed'))).toBe('supportErrors.TicketClosed');
    expect(supportErrorKey(error(404))).toBe('supportErrors.NotFound');
    expect(supportErrorKey(error(422, 'Other'))).toBe('supportErrors.Unknown');
    expect(supportErrorKey(new HttpErrorResponse({ status: 0 }))).toBe('common.networkError');
  });
});
