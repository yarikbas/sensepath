import { DatasetSummary, ObjectClass } from '../app/core/catalog/catalog.models';

/** The catalogue of the site and the own things of a person, shared by the tests. */
export const CLASSES: ObjectClass[] = [
  { id: 'k1', key: 'keys', name: 'Ключі', library: true },
  { id: 'k2', key: 'umbrella', name: 'Парасоля', library: true },
  { id: 'k3', key: 'phone', name: 'Телефон', library: true },
  { id: 'k4', key: 'cup', name: 'Чашка', library: true },
  { id: 'k5', key: 'vinyk', name: 'Віник', library: false },
];

const own = (
  id: string,
  name: string,
  classId: string,
  kind: 'personal' | 'wanted',
  status: 'Draft' | 'Ready',
): DatasetSummary => ({
  id,
  name,
  status,
  kind,
  classCount: 1,
  classIds: [classId],
  updatedAt: '2026-12-25T10:00:00Z',
});

export const OWN: DatasetSummary[] = [
  own('d1', 'Мої ключі від дачі', 'k1', 'personal', 'Ready'),
  own('d2', 'Віник', 'k5', 'wanted', 'Draft'),
  own('d3', 'Моя чашка', 'k4', 'personal', 'Draft'),
];

/** Stand-in for CatalogApi with the catalogue and the own things above. */
export function fakeCatalog(own: readonly DatasetSummary[] = OWN) {
  return {
    listClasses: async () => CLASSES,
    listDatasets: async ({ kind }: { kind?: string }) => ({
      items: own.filter((d) => d.kind === kind),
    }),
  };
}
