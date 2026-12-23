import { TestBed } from '@angular/core/testing';
import { CatalogApi } from './catalog-api';
import { ClassNames } from './class-names';

describe('ClassNames', () => {
  const api = { listClasses: vi.fn() };

  async function load() {
    TestBed.configureTestingModule({ providers: [{ provide: CatalogApi, useValue: api }] });
    return TestBed.inject(ClassNames).load();
  }

  beforeEach(() => {
    api.listClasses.mockReset().mockResolvedValue([
      { id: 'c1', key: 'keys', name: 'Ключі', library: true },
      { id: 'c2', key: 'my-mug', name: 'Моя кружка', library: false },
    ]);
  });

  it('gives the name of a class, or its key when the class is not known', async () => {
    const names = await load();
    expect(names.of('keys')).toBe('Ключі');
    expect(names.of('someone-elses')).toBe('someone-elses');
  });

  it('turns a model name made of keys into names, without the version', async () => {
    const names = await load();
    expect(names.ofModel('keys, my-mug (v1)')).toBe('Ключі, Моя кружка');
    expect(names.ofModel('keys, uah-1, my-mug, … (v12)')).toBe('Ключі, uah-1, Моя кружка, …');
    expect(names.ofModel('Гроші')).toBe('Гроші');
  });

  it('takes the names another person gave, for their model or only where there is no own name', async () => {
    const theirs = { 'my-mug': 'Кружка Олени', bell: 'Дзвінок' };
    const names = await load();
    expect(names.with(theirs).of('my-mug')).toBe('Кружка Олени');
    expect(names.or(theirs).of('my-mug')).toBe('Моя кружка');
    expect(names.or(theirs).of('bell')).toBe('Дзвінок');
    expect(names.with(undefined).of('keys')).toBe('Ключі');
    expect(names.of('bell')).toBe('bell');
  });

  it('falls back to keys when catalog does not answer', async () => {
    api.listClasses.mockRejectedValue(new Error('down'));
    expect((await load()).of('keys')).toBe('keys');
  });
});
