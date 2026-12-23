import { TestBed } from '@angular/core/testing';
import { CatalogApi } from './catalog-api';
import { ClassNames } from './class-names';

describe('ClassNames', () => {
  const api = { listClasses: vi.fn() };

  async function load(options?: { own: boolean }) {
    TestBed.configureTestingModule({ providers: [{ provide: CatalogApi, useValue: api }] });
    return TestBed.inject(ClassNames).load(options);
  }

  beforeEach(() => {
    api.listClasses.mockReset().mockResolvedValue([
      { id: 'c1', key: 'keys', name: 'Ключі', library: true },
      { id: 'c2', key: 'my-mug', name: 'Моя кружка', library: false },
    ]);
  });

  it('gives the name of a shared class, or the key when the class is not known', async () => {
    const names = await load();
    expect(names.of('keys')).toBe('Ключі');
    expect(names.of('someone-elses')).toBe('someone-elses');
  });

  it('leaves out own classes: the same key may be another thing in the model of another person', async () => {
    expect((await load()).of('my-mug')).toBe('my-mug');
  });

  it('knows own classes for what the person made', async () => {
    const names = await load({ own: true });
    expect(names.of('my-mug')).toBe('Моя кружка');
    expect(names.of('keys')).toBe('Ключі');
  });

  it('turns a model name made of keys into names, without the version', async () => {
    const names = (await load()).with({ 'my-mug': 'Моя кружка' });
    expect(names.ofModel('keys, my-mug (v1)')).toBe('Ключі, Моя кружка');
    expect(names.ofModel('keys, uah-1, my-mug, … (v12)')).toBe('Ключі, uah-1, Моя кружка, …');
    expect(names.ofModel('Гроші')).toBe('Гроші');
  });

  it('takes the names of one model without changing the shared ones', async () => {
    const names = await load();
    expect(names.with({ keys: 'Ключі Олени', bell: 'Дзвінок' }).of('keys')).toBe('Ключі Олени');
    expect(names.with(undefined).of('keys')).toBe('Ключі');
    expect(names.of('bell')).toBe('bell');
  });

  it('falls back to keys when catalog does not answer', async () => {
    api.listClasses.mockRejectedValue(new Error('down'));
    expect((await load()).of('keys')).toBe('keys');
  });
});
