import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { StaffSupportApi } from './staff-support-api';

const STAFF = '/api/support/staff';

describe('StaffSupportApi', () => {
  let api: StaffSupportApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(StaffSupportApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it.each([
    ['GET', `${STAFF}/stats`, (a: StaffSupportApi) => a.stats(), null],
    ['GET', `${STAFF}/tickets`, (a: StaffSupportApi) => a.waiting(), null],
    ['GET', `${STAFF}/tickets/for-admin`, (a: StaffSupportApi) => a.forAdmin(), null],
    [
      'GET',
      `${STAFF}/tickets/history?everybody=true&search=x&page=2`,
      (a: StaffSupportApi) => a.history({ everybody: true, search: 'x', page: 2 }),
      null,
    ],
    ['POST', `${STAFF}/tickets/t1/take`, (a: StaffSupportApi) => a.take('t1'), {}],
    [
      'POST',
      `${STAFF}/tickets/t1/hand-over`,
      (a: StaffSupportApi) => a.handOver('t1', null),
      { to: null },
    ],
    [
      'POST',
      `${STAFF}/tickets/t1/urgent`,
      (a: StaffSupportApi) => a.markUrgent('t1', true),
      { urgent: true },
    ],
    [
      'POST',
      `${STAFF}/tickets/t1/ask-admin`,
      (a: StaffSupportApi) => a.askAdmin('t1', 'Як бути?'),
      { text: 'Як бути?' },
    ],
    [
      'POST',
      `${STAFF}/tickets/t1/notes`,
      (a: StaffSupportApi) => a.note('t1', 'Так'),
      { text: 'Так' },
    ],
    ['GET', `${STAFF}/colleagues`, (a: StaffSupportApi) => a.colleagues(), null],
    ['GET', '/api/devices/support/people/u1', (a: StaffSupportApi) => a.person('u1'), null],
    [
      'POST',
      `${STAFF}/questions`,
      (a: StaffSupportApi) => a.addQuestion({ language: 'uk', question: 'Q', answer: 'A' }),
      { language: 'uk', question: 'Q', answer: 'A' },
    ],
    [
      'PUT',
      `${STAFF}/questions/q1`,
      (a: StaffSupportApi) =>
        a.changeQuestion({ id: 'q1', language: 'uk', question: 'Q', answer: 'A' }),
      { language: 'uk', question: 'Q', answer: 'A' },
    ],
    ['DELETE', `${STAFF}/questions/q1`, (a: StaffSupportApi) => a.removeQuestion('q1'), null],
    ['GET', `${STAFF}/quick-replies`, (a: StaffSupportApi) => a.quickReplies(), null],
    [
      'POST',
      `${STAFF}/quick-replies`,
      (a: StaffSupportApi) => a.addQuickReply({ title: 'T', text: 'X' }),
      { title: 'T', text: 'X' },
    ],
    [
      'PUT',
      `${STAFF}/quick-replies/r1`,
      (a: StaffSupportApi) => a.changeQuickReply({ id: 'r1', title: 'T', text: 'X' }),
      { title: 'T', text: 'X' },
    ],
    ['DELETE', `${STAFF}/quick-replies/r1`, (a: StaffSupportApi) => a.removeQuickReply('r1'), null],
  ] as const)('%s %s', async (method, url, call, body) => {
    const done = call(api);
    const sent = http.expectOne((r) => r.method === method && r.urlWithParams === url);
    expect(sent.request.body).toEqual(body);
    sent.flush({});
    await done;
  });

  it('fetches the sound of a message with the access token', async () => {
    const sound = api.recording('t1', 'm1');
    const request = http.expectOne('/api/support/tickets/t1/messages/m1/recording');
    request.flush(new Blob(['sound']));
    expect((await sound).size).toBe(5);
  });
});
