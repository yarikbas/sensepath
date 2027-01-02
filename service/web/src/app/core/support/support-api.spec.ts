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

  it('reads the frequent questions in the language of the site', async () => {
    const questions = api.questions('uk');
    http.expectOne('/api/support/questions?language=uk').flush([{ id: 'q1' }]);
    expect(await questions).toHaveLength(1);
  });

  it('says whether the answer has helped and adds the voice of a message', async () => {
    const rated = api.rate('t1', false);
    const rate = http.expectOne('/api/support/tickets/t1/helped');
    expect([rate.request.method, rate.request.body]).toEqual(['POST', { helped: false }]);
    rate.flush({ ...TICKET, helped: false });
    expect((await rated).helped).toBe(false);

    const sound = new Blob(['sound'], { type: 'audio/webm' });
    const attached = api.attach('t1', 'm1', sound);
    const put = http.expectOne('/api/support/tickets/t1/messages/m1/recording');
    expect([put.request.method, put.request.body]).toEqual(['PUT', sound]);
    expect(put.request.headers.get('Content-Type')).toBe('audio/webm');
    put.flush(null, { status: 204, statusText: 'No Content' });
    await attached;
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
