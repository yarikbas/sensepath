import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ClassNameList, ClassNames } from '../catalog/class-names';
import { DevicesApi } from './devices-api';
import { DevicePackage, DeviceSettings, PublishedModel } from './devices.models';

/** The model of the wearable and what it may say. A device works with one model at a time. */
export interface ChosenModel {
  models: readonly PublishedModel[];
  model: PublishedModel | null;
  /** There has been a package with it; before the first one it is only the model to start with. */
  installed: boolean;
  packages: readonly DevicePackage[];
  settings: DeviceSettings;
  names: ClassNameList;
  /** Class keys the device calls out, by their names in the alphabetical order. */
  active: string[];
  /** Known to the model, but the person has turned them off. */
  silent: string[];
}

/**
 * "My model" of a person with a device. The devices service has no such record: the model is the one
 * in the newest package, and the items are its classes that the settings let the device call out.
 */
@Injectable({ providedIn: 'root' })
export class DeviceModel {
  private readonly api = inject(DevicesApi);
  private readonly classNames = inject(ClassNames);
  private readonly i18n = inject(TranslocoService);

  async load(): Promise<ChosenModel> {
    const [models, packages, config, names] = await Promise.all([
      this.api.models(),
      this.api.packages(),
      this.api.config(),
      this.classNames.load(),
    ]);
    const inUse = modelInUse(models, packages);
    const model = inUse ?? models.find((m) => m.starter) ?? models[0] ?? null;
    return this.sorted({
      models,
      model,
      installed: inUse !== null,
      packages,
      settings: config.settings,
      names: models.reduce((all, m) => all.or(m.classNames), names).with(model?.classNames),
    });
  }

  /** The device calls out these items and no others. */
  async callOut(chosen: ChosenModel, keys: readonly string[]): Promise<ChosenModel> {
    const labels = chosen.model?.labels ?? [];
    const some = labels.filter((l) => keys.includes(l));
    // For the device an empty list means every class, also those a newer model will have.
    const activeClasses = some.length === labels.length ? [] : some;
    // The settings page may have saved something in the meantime.
    const { settings } = await this.api.config();
    const saved = await this.api.saveConfig({ ...settings, activeClasses });
    return this.sorted({ ...chosen, settings: saved.settings });
  }

  /** The device gets the model with its next package. Another model starts with all its items on. */
  async install(chosen: ChosenModel, model: PublishedModel): Promise<DevicePackage> {
    if (model.id !== chosen.model?.id && chosen.settings.activeClasses.length > 0) {
      await this.callOut({ ...chosen, model }, model.labels);
    }
    return this.api.requestPackage(model.id);
  }

  title(model: PublishedModel, names: ClassNameList): string {
    const name = this.named(model.name, model, names);
    return this.i18n.translate('community.named', { name, version: model.version });
  }

  /** The model of a package, called the same as on the other pages. */
  nameOf(p: DevicePackage, { models, names }: Pick<ChosenModel, 'models' | 'names'>): string {
    return this.named(
      p.modelName,
      models.find((m) => m.id === p.modelId),
      names,
    );
  }

  itemsOf(model: PublishedModel, names: ClassNameList, most: number): string {
    return this.listOf(model.labels, names.with(model.classNames), most);
  }

  /** "Ключі, чашка і ще 5": long lists are not remembered by ear. */
  listOf(keys: readonly string[], names: ClassNameList, most: number): string {
    const some = keys.slice(0, most).map((k) => names.of(k));
    const more = keys.length - some.length;
    return more > 0
      ? `${some.join(', ')} ${this.i18n.translate('community.more', { count: more })}`
      : some.join(', ');
  }

  private named(name: string, model: PublishedModel | undefined, names: ClassNameList): string {
    return model?.starter
      ? this.i18n.translate('community.starter')
      : names.with(model?.classNames).ofModel(name);
  }

  private sorted(chosen: Omit<ChosenModel, 'active' | 'silent'>): ChosenModel {
    const { model, settings, names } = chosen;
    const lang = this.i18n.getActiveLang();
    // "numeric": 2 ₴ goes before 10 ₴.
    const labels = [...(model?.labels ?? [])].sort((a, b) =>
      names.of(a).localeCompare(names.of(b), lang, { numeric: true }),
    );
    const isActive = (key: string) =>
      settings.activeClasses.length === 0 || settings.activeClasses.includes(key);
    return {
      ...chosen,
      active: labels.filter(isActive),
      silent: labels.filter((l) => !isActive(l)),
    };
  }
}

/** The model of the newest package. */
function modelInUse(
  models: readonly PublishedModel[],
  packages: readonly DevicePackage[],
): PublishedModel | null {
  const newestFirst = packages
    .filter((p) => p.status !== 'Failed')
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  for (const p of newestFirst) {
    const model = models.find((m) => m.id === p.modelId);
    if (model) {
      return model;
    }
  }
  return null;
}
