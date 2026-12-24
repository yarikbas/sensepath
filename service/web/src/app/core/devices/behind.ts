import { ChosenModel, newestPackage } from './device-model';
import { PersonalItem, PublishedModel } from './devices.models';

/** What has changed on the site since the newest package, so no device can know it yet. */
export interface Behind {
  /** Ready own items that a new package would add, or that were changed since. */
  items: readonly PersonalItem[];
  settings: boolean;
  /** A newer ready-made model than the one in the package. */
  model: PublishedModel | null;
  /** The package was deleted together with an own item in it. */
  removed: boolean;
}

/** `null` when a new package would bring nothing new, or when there has been none to compare with. */
export function behind(
  { models, packages, configVersion }: Pick<ChosenModel, 'models' | 'packages' | 'configVersion'>,
  own: readonly PersonalItem[],
): Behind | null {
  const newest = newestPackage(models, packages);
  const model = models.find((m) => m.id === newest?.modelId);
  if (!newest || !model) {
    return null;
  }
  const items = own.filter(
    (i) =>
      model.labels.includes(i.classKey) &&
      // The services write times with a different number of digits, so they are not compared as texts.
      (!newest.personalItemIds.includes(i.id) ||
        Date.parse(i.readyAt) > Date.parse(newest.requestedAt)),
  );
  const settings = configVersion > newest.configVersion;
  const removed = newest.status === 'Removed';
  const newer = newerStarter(models, model);
  return items.length > 0 || settings || removed || newer
    ? { items, settings, model: newer, removed }
    : null;
}

function newerStarter(
  models: readonly PublishedModel[],
  current: PublishedModel,
): PublishedModel | null {
  if (!current.starter) {
    return null;
  }
  const [last] = models
    .filter((m) => m.starter)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return Date.parse(last.publishedAt) > Date.parse(current.publishedAt) ? last : null;
}
