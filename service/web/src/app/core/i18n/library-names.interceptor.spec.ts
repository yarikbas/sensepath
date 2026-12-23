import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import starter from '../../../../../catalog/starter/starter.json';
import en from '../../../../public/i18n/en.json';
import uk from '../../../../public/i18n/uk.json';
import { translocoTesting } from '../../../testing/i18n';
import { libraryNamesInterceptor } from './library-names.interceptor';

describe('libraryNamesInterceptor', () => {
  async function answer(lang: 'uk' | 'en', body: object, url = '/api/catalog/classes') {
    TestBed.configureTestingModule({
      imports: [translocoTesting(lang)],
      providers: [
        provideHttpClient(withInterceptors([libraryNamesInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    const got = firstValueFrom(TestBed.inject(HttpClient).get(url));
    TestBed.inject(HttpTestingController).expectOne(url).flush(body);
    return got;
  }

  const keys = { key: 'keys', name: 'Ключі' };
  const mine = { key: 'my-pan', name: 'Моя пательня' };

  it('names the classes of the library in the language of the site', async () => {
    expect(await answer('en', [keys, { classes: [keys, mine], total: 2 }, null])).toEqual([
      { key: 'keys', name: 'Keys' },
      { classes: [{ key: 'keys', name: 'Keys' }, mine], total: 2 },
      null,
    ]);
  });

  it('names them in a model too', async () => {
    const classNames = { keys: 'Ключі', 'my-pan': 'Моя пательня', constructor: 'Конструктор' };
    expect(await answer('en', [{ classNames }, { classNames: null }])).toEqual([
      { classNames: { ...classNames, keys: 'Keys' } },
      { classNames: null },
    ]);
  });

  it('leaves Ukrainian and what is not from our services alone', async () => {
    expect(await answer('uk', [keys])).toEqual([keys]);
    TestBed.resetTestingModule();
    expect(await answer('en', [keys], '/i18n/en.json')).toEqual([keys]);
  });

  it('knows every class of the ready-made dataset', () => {
    const library = Object.fromEntries(starter.classes.map((c) => [c.key, c.name]));
    expect(uk.library).toEqual(library);
    expect(Object.keys(en.library)).toEqual(Object.keys(library));
  });
});
