import { TestBed } from '@angular/core/testing';
import { PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { CLASSES, OWN } from '../../../testing/things';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { Things } from '../things/things';
import { ReadyModels } from './ready-models';

const starter = {
  ...PUBLISHED,
  id: 's2',
  starter: true,
  purpose: 'Home' as const,
  labels: ['keys', 'cup', 'phone', 'umbrella'],
  publishedAt: '2026-12-20T08:00:00Z',
};
const older = { ...starter, id: 's1', publishedAt: '2026-12-01T08:00:00Z' };

describe('ReadyModels', () => {
  async function load() {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        {
          provide: CatalogApi,
          useValue: {
            listClasses: async () => CLASSES,
            listDatasets: async () => ({ items: OWN }),
          },
        },
        { provide: DevicesApi, useValue: { models: async () => [older, PUBLISHED, starter] } },
      ],
    });
    return {
      models: await TestBed.inject(ReadyModels).load(),
      things: await TestBed.inject(Things).load(),
    };
  }

  it('offers the newest model of the site first and keeps the older one for those who have it', async () => {
    const { models } = await load();
    expect(models.offered.map((m) => m.id)).toEqual(['s2', 'm1']);
    expect(models.find('s1')).toBe(older);
    expect(models.find('gone')).toBeNull();
  });

  it('says what a model is for and gives a few examples', async () => {
    const { models, things } = await load();
    expect(models.title(starter, things)).toBe('Речі вдома');
    expect(models.about(starter, things)).toBe(
      'Для дому. Знаходить: ключі, чашка, телефон і ще 1. Автор: Олена.',
    );
    expect(models.about({ ...starter, purpose: 'General', author: 'SensePath' }, things)).toContain(
      'Автор: SensePath.',
    );
    const money = {
      ...PUBLISHED,
      classNames: { 'uah-100': '100 гривень', 'uah-500': '500 гривень' },
    };
    expect(models.title(money, things)).toBe('Гроші');
    expect(models.about(money, things)).toBe(
      'Для магазину. Знаходить: 100 гривень, 500 гривень. Автор: Олена.',
    );
    expect(models.title({ ...money, title: '', name: 'uah-100 (v1)' }, things)).toBe('100 гривень');
  });
});
