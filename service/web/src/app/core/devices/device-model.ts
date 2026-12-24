import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { ClassNameList, ClassNames } from '../catalog/class-names';
import { DevicesApi } from './devices-api';
import { LateDevice, lateDevices } from './late';
import { Device, DevicePackage, DeviceSettings, PublishedModel } from './devices.models';

/**
 * How far the chosen model is on its way to a device. Only `installed` is confirmed by a device.
 * `ready` may also mean that a file was put on it by hand: the device tells so when it is online.
 */
export type ModelState = 'new' | 'building' | 'ready' | 'removed' | 'installed';

/** A device that last reported a package with another model than the chosen one. */
export interface OtherModel {
  device: Device;
  package: DevicePackage;
}

/** The model of the wearable and what it may say. A device works with one model at a time. */
export interface ChosenModel {
  models: readonly PublishedModel[];
  model: PublishedModel | null;
  /** Without a package (`new`) it is only the model to start with. */
  state: ModelState;
  elsewhere: readonly OtherModel[];
  /** Devices that have not taken the newest package: what is chosen here is not what they do. */
  late: readonly LateDevice[];
  packages: readonly DevicePackage[];
  settings: DeviceSettings;
  configVersion: number;
  /** Class names that mean the same for everybody. */
  library: ClassNameList;
  /** Class names of the chosen model. Those of another model may use the same keys for other things. */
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
    const [models, packages, devices, deliveries, config, library] = await Promise.all([
      this.api.models(),
      this.api.packages(),
      this.api.devices(),
      this.api.deliveries().catch(() => []), // without them the page only says less
      this.api.config(),
      this.classNames.load(),
    ]);
    const newest = newestPackage(models, packages);
    const model =
      models.find((m) => m.id === newest?.modelId) ?? newestStarter(models) ?? models[0] ?? null;
    const reported = devices
      .filter((d) => !d.revoked)
      .flatMap((device) => {
        const installed = packages.find((p) => p.id === device.installedPackageId);
        return installed ? [{ device, package: installed }] : [];
      });
    const elsewhere = reported.filter((r) => r.package.modelId !== model?.id);
    return this.sorted({
      models,
      model,
      state: elsewhere.length < reported.length ? 'installed' : stateOf(newest),
      elsewhere,
      late: lateDevices(newest, devices, deliveries),
      packages,
      settings: config.settings,
      configVersion: config.version,
      library,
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
    return this.sorted({
      ...chosen,
      settings: saved.settings,
      configVersion: saved.version,
    });
  }

  /** The device gets the model with its next package. Another model starts with all its items on. */
  async install(chosen: ChosenModel, model: PublishedModel): Promise<DevicePackage> {
    // The page may have been open for long: the choice is taken as it is now.
    const { settings } = await this.api.config();
    const { activeClasses } = settings;
    const allOn =
      activeClasses.length > 0 &&
      (model.id !== chosen.model?.id || !isChoiceFor(model, activeClasses));
    if (!allOn) {
      return this.api.requestPackage(model.id);
    }
    // The package takes the settings as they are when it is requested.
    const cleared = await this.api.saveConfig({ ...settings, activeClasses: [] });
    try {
      return await this.api.requestPackage(model.id);
    } catch (e) {
      // The device keeps the model it has, so what was turned off for it stays off.
      const now = await this.api.config();
      if (now.version === cleared.version) {
        await this.api.saveConfig({ ...now.settings, activeClasses });
      }
      throw e;
    }
  }

  title(model: PublishedModel, chosen: Pick<ChosenModel, 'library'>): string {
    const name = this.named(model.name, model, chosen);
    return this.i18n.translate('community.named', { name, version: model.version });
  }

  /** The model of a package, called the same as on the other pages. */
  nameOf(p: DevicePackage, chosen: Pick<ChosenModel, 'models' | 'library'>): string {
    return this.named(
      p.modelName,
      chosen.models.find((m) => m.id === p.modelId),
      chosen,
    );
  }

  itemsOf(model: PublishedModel, { library }: ChosenModel, most: number): string {
    return this.listOf(itemNames(model, library), most);
  }

  /** Items that the person would get only with another model. */
  newItems({ models, model, library }: ChosenModel): string[] {
    const known = model ? itemNames(model, library) : [];
    const all = models.flatMap((m) => itemNames(m, library));
    return [...new Set(all)].filter((name) => !known.includes(name));
  }

  /** "Ключі, чашка і ще 5": long lists are not remembered by ear. */
  listOf(names: readonly string[], most: number): string {
    const some = names.slice(0, most).join(', ');
    const more = names.length - most;
    return more > 0 ? `${some} ${this.i18n.translate('community.more', { count: more })}` : some;
  }

  private named(
    name: string,
    model: PublishedModel | undefined,
    { library }: Pick<ChosenModel, 'library'>,
  ): string {
    return model?.starter
      ? this.i18n.translate('community.starter')
      : model?.title || library.with(model?.classNames).ofModel(name);
  }

  private sorted(chosen: Omit<ChosenModel, 'names' | 'active' | 'silent'>): ChosenModel {
    const { model, settings, library } = chosen;
    const names = library.with(model?.classNames);
    const lang = this.i18n.getActiveLang();
    // "numeric": 2 ₴ goes before 10 ₴.
    const labels = [...(model?.labels ?? [])].sort((a, b) =>
      names.of(a).localeCompare(names.of(b), lang, { numeric: true }),
    );
    const isActive = (key: string) =>
      !isChoiceFor(model, settings.activeClasses) || settings.activeClasses.includes(key);
    return {
      ...chosen,
      names,
      active: labels.filter(isActive),
      silent: labels.filter((l) => !isActive(l)),
    };
  }
}

/** Items chosen for a model that its owner has stopped sharing since may have nothing in common with this one. */
function isChoiceFor(model: PublishedModel | null, activeClasses: readonly string[]): boolean {
  return activeClasses.some((key) => model?.labels.includes(key));
}

function itemNames(model: PublishedModel, library: ClassNameList): string[] {
  const names = library.with(model.classNames);
  return model.labels.map((key) => names.of(key));
}

/** The ready-made model of the site as it is now; the ones before it stay published for those who have them. */
export function newestStarter(models: readonly PublishedModel[]): PublishedModel | null {
  const [last] = models
    .filter((m) => m.starter)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return last ?? null;
}

/** The newest package that was not refused and whose model can still be chosen. */
export function newestPackage(
  models: readonly PublishedModel[],
  packages: readonly DevicePackage[],
): DevicePackage | null {
  const newestFirst = packages
    .filter((p) => p.status !== 'Failed' && models.some((m) => m.id === p.modelId))
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  return newestFirst[0] ?? null;
}

function stateOf(newest: DevicePackage | null): ModelState {
  switch (newest?.status) {
    case 'Requested':
      return 'building';
    case 'Ready':
      return 'ready';
    case 'Removed':
      return 'removed';
    default:
      return 'new';
  }
}
