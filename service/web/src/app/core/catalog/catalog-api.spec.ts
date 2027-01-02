import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { CatalogApi } from './catalog-api';
import { DatasetPage, ImageItem, UploadTicket } from './catalog.models';
import { nextRequest } from '../../../testing/http';

describe('CatalogApi', () => {
  let api: CatalogApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(CatalogApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists datasets and sends only the filters that are set', async () => {
    const page: DatasetPage = { items: [], total: 0, page: 2, pageSize: 10 };
    const result = api.listDatasets({ search: 'дім', sort: '-name', page: 2, pageSize: 10 });

    const req = http.expectOne((r) => r.url === '/api/catalog/datasets');
    expect(req.request.params.get('search')).toBe('дім');
    expect(req.request.params.get('sort')).toBe('-name');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.get('pageSize')).toBe('10');
    expect(req.request.params.has('status')).toBe(false);
    req.flush(page);

    expect(await result).toEqual(page);
  });

  it('creates, updates and deletes a dataset', async () => {
    const body = { name: 'Кухня', description: null, classIds: ['c1'] };

    const created = api.createDataset(body);
    const post = http.expectOne('/api/catalog/datasets');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(body);
    post.flush({ id: 'd1' });
    expect((await created).id).toBe('d1');

    const updated = api.updateDataset('d1', body);
    const put = http.expectOne('/api/catalog/datasets/d1');
    expect(put.request.method).toBe('PUT');
    put.flush({ id: 'd1' });
    await updated;

    const deleted = api.deleteDataset('d1');
    const del = http.expectOne('/api/catalog/datasets/d1');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await deleted;
  });

  it('lists and creates object classes', async () => {
    const list = api.listClasses();
    http
      .expectOne('/api/catalog/classes')
      .flush([{ id: 'c1', key: 'cup', name: 'Чашка', library: true }]);
    expect((await list)[0].name).toBe('Чашка');

    const created = api.createClass({ key: 'my-keys', name: 'Мої ключі' });
    const post = http.expectOne('/api/catalog/classes');
    expect(post.request.body).toEqual({ key: 'my-keys', name: 'Мої ключі' });
    post.flush({ id: 'c2', key: 'my-keys', name: 'Мої ключі', library: false });
    expect((await created).id).toBe('c2');

    const removed = api.deleteClass('c2');
    const del = http.expectOne('/api/catalog/classes/c2');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await removed;
  });

  it('asks for the consent to process photos and gives it', async () => {
    const before = api.photoConsent();
    http.expectOne('/api/catalog/photo-consent').flush({ givenAt: null });
    expect(await before).toBeNull();

    const given = api.givePhotoConsent();
    const request = http.expectOne('/api/catalog/photo-consent');
    expect(request.request.method).toBe('POST');
    request.flush({ givenAt: '2026-12-22T12:00:00Z' });
    expect(await given).toBe('2026-12-22T12:00:00Z');
  });

  it('uploads a photo: asks for a link, puts the file there without our token, then completes', async () => {
    const file = new File(['abc'], 'чашка.jpg', { type: 'image/jpeg' });
    const ticket: UploadTicket = {
      id: 'i1',
      uploadUrl: 'http://localhost:8080/catalog-images/datasets/d1/i1?X-Amz-Signature=x',
      contentType: 'image/jpeg',
      expiresAt: '2030-01-01T00:00:00Z',
      maxSizeBytes: 15 * 1024 * 1024,
    };
    const image: ImageItem = {
      id: 'i1',
      fileName: 'чашка.jpg',
      contentType: 'image/jpeg',
      sizeBytes: 3,
      status: 'Uploaded',
      downloadUrl: null,
      thumbnailUrl: null,
      width: null,
      height: null,
      facesBlurred: null,
      duplicateOf: null,
      rejection: null,
      createdAt: '2030-01-01T00:00:00Z',
    };

    const result = api.uploadImage('d1', file);

    const start = await nextRequest(http, '/api/catalog/datasets/d1/images');
    expect(start.request.method).toBe('POST');
    expect(start.request.body).toEqual({ contentType: 'image/jpeg', fileName: 'чашка.jpg' });
    start.flush(ticket);

    const put = await nextRequest(http, ticket.uploadUrl);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toBe(file);
    expect(put.request.headers.get('Content-Type')).toBe('image/jpeg');
    put.flush(null);

    const complete = await nextRequest(http, '/api/catalog/datasets/d1/images/i1/complete');
    expect(complete.request.method).toBe('POST');
    complete.flush(image);

    expect(await result).toEqual(image);
  });

  it('downloads a photo by its signed link', async () => {
    const url = 'http://localhost:8080/catalog-images/datasets/d1/i1.clean?X-Amz-Signature=x';
    const photo = api.downloadPhoto(url);
    const req = http.expectOne(url);
    expect(req.request.responseType).toBe('blob');
    const blob = new Blob(['abc'], { type: 'image/jpeg' });
    req.flush(blob);
    expect(await photo).toBe(blob);
  });

  it('lists and deletes photos of a dataset', async () => {
    const list = api.listImages('d1');
    http.expectOne('/api/catalog/datasets/d1/images').flush([]);
    expect(await list).toEqual([]);

    const deleted = api.deleteImage('d1', 'i1');
    const del = http.expectOne('/api/catalog/datasets/d1/images/i1');
    expect(del.request.method).toBe('DELETE');
    del.flush(null);
    await deleted;
  });

  it('reads the boxes of a dataset and saves those that came with an archive', async () => {
    const boxes = api.annotations('d1');
    http.expectOne('/api/catalog/datasets/d1/annotations').flush([]);
    expect(await boxes).toEqual([]);

    const saved = api.saveLabels('d1', 'i1', [], null);
    const save = http.expectOne('/api/catalog/datasets/d1/images/i1/labels');
    expect([save.request.method, save.request.body]).toEqual(['PUT', { boxes: [], credit: null }]);
    save.flush(null);
    await saved;
  });

  it('sends a dataset to the check, says whether photos may be published, and takes it back', async () => {
    const sent = api.send('d1', true);
    const send = http.expectOne('/api/catalog/datasets/d1/send');
    expect([send.request.method, send.request.body]).toEqual(['POST', { publish: true }]);
    send.flush({ id: 'd1', status: 'Labeling' });
    expect((await sent).status).toBe('Labeling');

    const back = api.reopen('d1');
    http.expectOne('/api/catalog/datasets/d1/reopen').flush({ id: 'd1', status: 'Draft' });
    expect((await back).status).toBe('Draft');
  });

  it('gives an annotator one photo after another and takes the decisions', async () => {
    const summary = api.checkSummary();
    http.expectOne('/api/catalog/labeling').flush({ waiting: 3 });
    expect((await summary).waiting).toBe(3);

    const first = api.nextPhoto();
    const next = http.expectOne('/api/catalog/labeling/next');
    expect(next.request.method).toBe('POST');
    next.flush({ id: 'p1' });
    expect((await first)?.id).toBe('p1');

    const none = api.nextPhoto('p1');
    http
      .expectOne('/api/catalog/labeling/next?insteadOf=p1')
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(await none).toBeNull();

    const decided = api.decide('p1', { refusal: 'Other', note: 'Це чохол' });
    const decide = http.expectOne('/api/catalog/labeling/photos/p1');
    expect([decide.request.method, decide.request.body]).toEqual([
      'PUT',
      { refusal: 'Other', note: 'Це чохол' },
    ]);
    decide.flush(null);
    await decided;

    const corrected = api.correctClass('p1', 'c1', { key: 'telefon', name: 'Телефон' });
    http.expectOne('/api/catalog/labeling/photos/p1/classes/c1').flush({ id: 'c9' });
    expect((await corrected).id).toBe('c9');

    const history = api.checkHistory(2);
    http.expectOne('/api/catalog/labeling/history?page=2').flush({ items: [], total: 0 });
    expect((await history).total).toBe(0);

    const own = api.checkedPhoto('p1');
    http.expectOne({ method: 'GET', url: '/api/catalog/labeling/photos/p1' }).flush({ id: 'p1' });
    expect((await own).id).toBe('p1');
  });
});
