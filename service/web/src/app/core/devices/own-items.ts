import { ChosenModel } from './device-model';
import { PersonalItem } from './devices.models';

/**
 * Will the device recognise a personal item of this kind? It finds a thing with its model first and
 * only then compares it with the photos, so an item of a kind the model does not know is left out of
 * the package. `muted`: the model knows the kind, but the settings keep the device silent about it.
 * `elsewhere`: another model that can be installed knows it; `nowhere`: no model does.
 */
export type KindFit = 'known' | 'muted' | 'elsewhere' | 'nowhere';

type Knowledge = Pick<ChosenModel, 'models' | 'model' | 'active'>;

/** Without a model there is nothing to compare with. */
export function kindFit(classKey: string, { models, model, active }: Knowledge): KindFit | null {
  if (!model) {
    return null;
  }
  if (model.labels.includes(classKey)) {
    return active.includes(classKey) ? 'known' : 'muted';
  }
  return models.some((m) => m.labels.includes(classKey)) ? 'elsewhere' : 'nowhere';
}

/** Ready items that the next package will not have. */
export function leftOut(items: readonly PersonalItem[], chosen: Knowledge): PersonalItem[] {
  return items.filter((i) => chosen.model && !chosen.model.labels.includes(i.classKey));
}
