import { TestBed } from '@angular/core/testing';
import { CLASSES, OWN } from '../../../testing/things';
import { translocoTesting } from '../../../testing/i18n';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetQuery } from '../catalog/catalog.models';
import { Things } from './things';

describe('Things', () => {
  const api = {
    listClasses: vi.fn(async () => CLASSES),
    listDatasets: vi.fn(async ({ kind }: DatasetQuery) => ({
      items: OWN.filter((d) => d.kind === kind),
    })),
    createClass: vi.fn(async (body: { key: string; name: string }) => ({
      ...body,
      id: 'new',
      library: false,
    })),
    createDataset: vi.fn(async () => ({ id: 'd9' })),
  };

  function setup() {
    api.createClass.mockClear();
    api.createDataset.mockClear();
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [{ provide: CatalogApi, useValue: api }],
    });
    return TestBed.inject(Things);
  }

  it('knows the catalogue and the own things of the person', async () => {
    const list = await setup().load();
    expect(list.catalogue.map((t) => t.name)).toEqual(['Ключі', 'Парасоля', 'Телефон', 'Чашка']);
    expect(list.own).toEqual(
      [
        { id: 'd2', key: 'vinyk', name: 'Віник', state: 'any' },
        { id: 'd3', key: 'cup', name: 'Моя чашка', state: 'unfinished' },
        { id: 'd1', key: 'keys', name: 'Мої ключі від дачі', state: 'ready' },
      ].sort((a, b) => a.name.localeCompare(b.name, 'uk')),
    );
    expect([list.nameOf('keys'), list.nameOf('somebody-s')]).toEqual(['Ключі', 'somebody-s']);
  });

  it.each([
    ['чи є у вас парасоля?', ['Парасоля']],
    ['Парасолю', ['Парасоля']],
    ['смартфон', ['Телефон']],
    ['ключі', ['Мої ключі від дачі', 'Ключі']],
    ['моя чашка', ['Моя чашка', 'Чашка']],
    ['каструля', []],
    ['чи є', []],
  ])('finds what is meant by "%s"', async (said, names) => {
    const list = await setup().load();
    expect(list.find(said).map((t) => t.name)).toEqual(names);
  });

  it('offers the thing of the catalogue instead of the one it has got photos for', async () => {
    const things = setup();
    const got = async ({ kind }: DatasetQuery) => ({
      items: OWN.filter((d) => d.kind === kind).map((d) =>
        d.kind === 'wanted' ? { ...d, classIds: ['k2'], name: 'Парасоля', status: 'Ready' } : d,
      ),
    });
    api.listDatasets.mockImplementationOnce(got as never).mockImplementationOnce(got as never);

    const list = await things.load();

    expect(list.named('парасоля')).toMatchObject({ id: 'd2', key: 'umbrella', state: 'collected' });
    expect(list.find('парасоля').map((t) => t.id)).toEqual([null]);
    expect(list.usable.map((t) => t.id)).not.toContain('d2');
    expect(list.like('парасоля')).toEqual([]);
  });

  it('knows all the own things, not only the first hundred of them', async () => {
    const things = setup();
    const many = Array.from({ length: 130 }, (_, i) => ({ ...OWN[0], id: `m${i}`, name: `${i}` }));
    const pages = async ({ kind, page = 1, pageSize = 20 }: DatasetQuery) => {
      const all = kind === 'personal' ? many : [];
      return { items: all.slice((page - 1) * pageSize, page * pageSize), total: all.length };
    };
    api.listDatasets.mockImplementationOnce(pages).mockImplementationOnce(pages);
    api.listDatasets.mockImplementationOnce(pages);

    expect((await things.load()).own).toHaveLength(130);
  });

  it('gives a thing of its own class when the latin spelling is taken by another', async () => {
    const things = setup();
    api.listClasses
      .mockResolvedValueOnce(CLASSES)
      .mockResolvedValueOnce([
        ...CLASSES,
        { id: 'c1', key: 'kastrulia', name: 'Інша каструля', library: false },
      ]);
    const list = await things.load();

    await things.create('Каструля', true, list);

    expect(api.createClass).toHaveBeenCalledWith({ key: 'kastrulia-2', name: 'Каструля' });
  });

  it('adds what a ready model knows besides the catalogue', async () => {
    const list = await setup().load();
    const model = { labels: ['keys', 'uah-100'], classNames: { 'uah-100': '100 гривень' } };
    expect(
      list
        .with(model)
        .find('100 гривень')
        .map((t) => t.key),
    ).toEqual(['uah-100']);
    expect(list.with(model).catalogue).toHaveLength(5);
  });

  it('tells which kind of thing an own one is', async () => {
    const list = await setup().load();
    expect(list.kindOf('Бабусині ключі від дачі')?.key).toBe('keys');
    // The thing is a cover, not a phone.
    expect(list.kindOf('Чохол для телефона')).toBeNull();
    expect(list.kindOf('Чашка для телефона')?.key).toBe('cup');
    expect(list.like('ключі від авто').map((t) => t.id)).toEqual(['d1']);
    expect(list.named('мої ключі від дачі')?.id).toBe('d1');
    expect(list.named('ключі')).toBeUndefined();
  });

  it('gives one thing of a known kind the class of the catalogue', async () => {
    const things = setup();
    const made = await things.create('Мої ключі від авто', false, await things.load());
    expect(api.createClass).not.toHaveBeenCalled();
    expect(api.createDataset).toHaveBeenCalledWith({
      name: 'Мої ключі від авто',
      description: null,
      classIds: ['k1'],
      kind: 'personal',
    });
    expect(made).toEqual({
      id: 'd9',
      name: 'Мої ключі від авто',
      key: 'keys',
      state: 'unfinished',
    });
  });

  it('makes a class for any thing the catalogue does not have, once', async () => {
    const things = setup();
    const list = await things.load();
    const made = await things.create('Каструля', true, list);
    expect(api.createClass).toHaveBeenCalledWith({ key: 'kastrulia', name: 'Каструля' });
    expect(api.createDataset).toHaveBeenCalledWith(
      expect.objectContaining({ classIds: ['new'], kind: 'wanted' }),
    );
    expect(made.state).toBe('any');

    api.createClass.mockClear();
    await things.create('віник', false, list);
    expect(api.createClass).not.toHaveBeenCalled();
    await things.create('???', false, list);
    expect(api.createClass).toHaveBeenCalledWith({ key: 'own', name: '???' });
  });
});
